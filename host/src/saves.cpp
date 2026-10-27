/**
 * 宿主存档 API（P1-10a，docs/superpowers/specs/2026-10-19-save-system-design.md）。
 *
 * 契约：
 * - GET    /api/saves        3 槽位列表，只回传 <slot>.meta.json 摘要；
 * - GET    /api/saves/:slot  完整 SaveFile；
 * - PUT    /api/saves/:slot  先写全量再写摘要，成功 204；
 * - DELETE /api/saves/:slot  删除双文件，成功 204。
 *
 * 宿主不解析 GameState；PUT 只扫描顶层 format/version/updatedAt/meta，
 * 用于生成 meta 摘要副本。顶层 version 接受版本白名单 [1, 2]（v1 兼容旧前端，
 * v2 为当前写入版本）；槽位白名单天然免疫路径穿越。
 */
#include "saves.h"

#include <algorithm>
#include <cctype>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <system_error>
#include <utility>

#include "civetweb.h"
#include "log.h"
#include "platform.h"

namespace game::saves {
namespace {

constexpr std::size_t kMaxSaveBytes = 8U * 1024U * 1024U;
constexpr std::size_t kMaxMetaBytes = 512U * 1024U;
constexpr int kMinSaveVersion = 1;
constexpr int kMaxSaveVersion = 2;
constexpr const char* kSlots[] = {"slot1", "slot2", "slot3"};
constexpr const char* kSavesPrefix = "/api/saves/";
constexpr const char* kSavesList = "/api/saves";

bool isSpace(char value) {
  return std::isspace(static_cast<unsigned char>(value)) != 0;
}

std::string trim(const std::string& text) {
  std::size_t begin = 0;
  while (begin < text.size() && isSpace(text[begin])) {
    ++begin;
  }
  std::size_t end = text.size();
  while (end > begin && isSpace(text[end - 1])) {
    --end;
  }
  return text.substr(begin, end - begin);
}

void skipWhitespace(const std::string& text, std::size_t& pos) {
  while (pos < text.size() && isSpace(text[pos])) {
    ++pos;
  }
}

bool scanString(const std::string& text, std::size_t& pos) {
  if (pos >= text.size() || text[pos] != '"') {
    return false;
  }
  ++pos;
  bool escaped = false;
  while (pos < text.size()) {
    const char value = text[pos++];
    if (escaped) {
      escaped = false;
    } else if (value == '\\') {
      escaped = true;
    } else if (value == '"') {
      return true;
    }
  }
  return false;
}

/** 扫描一个 JSON 值并保留原始文本；只做结构匹配，不解释业务字段。 */
bool scanValue(const std::string& text, std::size_t& pos, std::string& raw) {
  skipWhitespace(text, pos);
  if (pos >= text.size()) {
    return false;
  }
  const std::size_t start = pos;
  if (text[pos] == '"') {
    if (!scanString(text, pos)) {
      return false;
    }
    raw = text.substr(start, pos - start);
    return true;
  }
  if (text[pos] == '{' || text[pos] == '[') {
    const char open = text[pos];
    const char close = open == '{' ? '}' : ']';
    int depth = 0;
    bool inString = false;
    bool escaped = false;
    while (pos < text.size()) {
      const char value = text[pos++];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (value == '\\') {
          escaped = true;
        } else if (value == '"') {
          inString = false;
        }
        continue;
      }
      if (value == '"') {
        inString = true;
      } else if (value == open) {
        ++depth;
      } else if (value == close) {
        --depth;
        if (depth == 0) {
          raw = text.substr(start, pos - start);
          return true;
        }
      }
    }
    return false;
  }
  while (pos < text.size() && text[pos] != ',' && text[pos] != '}') {
    ++pos;
  }
  raw = trim(text.substr(start, pos - start));
  return !raw.empty();
}

/** 在顶层对象中查找成员，返回原始值文本；嵌套对象会被整体跳过。 */
bool topLevelMember(const std::string& json, const std::string& key, std::string& raw) {
  std::size_t pos = 0;
  skipWhitespace(json, pos);
  if (pos >= json.size() || json[pos] != '{') {
    return false;
  }
  ++pos;
  const std::string target = "\"" + key + "\"";
  while (true) {
    skipWhitespace(json, pos);
    if (pos >= json.size() || json[pos] == '}') {
      return false;
    }
    const std::size_t keyStart = pos;
    if (!scanString(json, pos)) {
      return false;
    }
    const std::string name = json.substr(keyStart, pos - keyStart);
    skipWhitespace(json, pos);
    if (pos >= json.size() || json[pos] != ':') {
      return false;
    }
    ++pos;
    std::string value;
    if (!scanValue(json, pos, value)) {
      return false;
    }
    if (name == target) {
      raw = value;
      return true;
    }
    skipWhitespace(json, pos);
    if (pos < json.size() && json[pos] == ',') {
      ++pos;
      continue;
    }
    return false;
  }
}

/** 判断版本片段是否落在宿主版本白名单内：允许可选 JSON 引号，其余必须是纯十进制整数。 */
bool isAcceptedVersion(const std::string& raw) {
  std::string digits = raw;
  if (digits.size() >= 2 && digits.front() == '"' && digits.back() == '"') {
    digits = digits.substr(1, digits.size() - 2);
  }
  if (digits.empty()) {
    return false;
  }
  long long value = 0;
  for (const char ch : digits) {
    if (ch < '0' || ch > '9') {
      return false;
    }
    value = value * 10 + (ch - '0');
    if (value > kMaxSaveVersion) {
      return false;  // 超过白名单上限直接拒绝，同时避免超长数字串溢出。
    }
  }
  return value >= kMinSaveVersion;
}

/** 校验 SaveFile 顶层包络并取出四个字段；不触碰 state 内容。 */
bool parseEnvelope(const std::string& json, std::string& format, std::string& version,
                   std::string& updatedAt, std::string& meta) {
  if (!topLevelMember(json, "format", format) ||
      !topLevelMember(json, "version", version) ||
      !topLevelMember(json, "updatedAt", updatedAt) ||
      !topLevelMember(json, "meta", meta)) {
    return false;
  }
  format = trim(format);
  version = trim(version);
  updatedAt = trim(updatedAt);
  meta = trim(meta);
  if (format != "\"sui-end-save\"" || !isAcceptedVersion(version)) {
    return false;
  }
  if (updatedAt.size() < 2 || updatedAt.front() != '"' || updatedAt.back() != '"') {
    return false;
  }
  if (meta.size() < 2 || meta.front() != '{' || meta.back() != '}') {
    return false;
  }
  return true;
}

std::string buildSummary(const std::string& format, const std::string& version,
                         const std::string& updatedAt, const std::string& meta) {
  return "{\"format\":" + format + ",\"version\":" + version +
         ",\"updatedAt\":" + updatedAt + ",\"meta\":" + meta + "}";
}

bool isValidSummary(const std::string& text) {
  std::string format;
  std::string version;
  std::string updatedAt;
  std::string meta;
  return parseEnvelope(text, format, version, updatedAt, meta);
}

int slotIndex(const std::string& name) {
  for (int index = 0; index < 3; ++index) {
    if (name == kSlots[index]) {
      return index;
    }
  }
  return -1;
}

std::filesystem::path slotFile(const std::filesystem::path& dir, int index,
                               const char* suffix) {
  return dir / (std::string(kSlots[index]) + suffix);
}

bool readFile(const std::filesystem::path& file, std::size_t maxBytes,
              std::string& out, std::string& error) {
  std::ifstream input(file, std::ios::binary);
  if (!input.is_open()) {
    error = "无法打开存档文件";
    return false;
  }
  input.seekg(0, std::ios::end);
  const std::streamoff length = input.tellg();
  if (length < 0) {
    error = "无法获取存档文件大小";
    return false;
  }
  if (static_cast<std::uint64_t>(length) > maxBytes) {
    error = "存档文件超过大小上限";
    return false;
  }
  input.seekg(0, std::ios::beg);
  out.resize(static_cast<std::size_t>(length));
  if (length > 0) {
    input.read(out.data(), length);
    if (!input) {
      error = "读取存档文件失败";
      return false;
    }
  }
  return true;
}

bool writeAtomic(const std::filesystem::path& target, const std::string& body,
                 std::string& error) {
  std::filesystem::path temporary = target;
  temporary += ".tmp";
  std::error_code ec;
  std::filesystem::remove(temporary, ec);

  std::ofstream output(temporary, std::ios::binary | std::ios::trunc);
  if (!output.is_open()) {
    error = "无法创建存档临时文件";
    return false;
  }
  output.write(body.data(), static_cast<std::streamsize>(body.size()));
  output.flush();
  if (!output) {
    output.close();
    std::filesystem::remove(temporary, ec);
    error = "写入存档临时文件失败";
    return false;
  }
  output.close();

  if (!replaceFile(temporary, target)) {
    std::filesystem::remove(temporary, ec);
    error = "替换存档文件失败";
    return false;
  }
  return true;
}

bool hasJsonContentType(mg_connection* conn) {
  const char* header = mg_get_header(conn, "Content-Type");
  if (header == nullptr) {
    return false;
  }
  std::string value(header);
  std::transform(value.begin(), value.end(), value.begin(), [](unsigned char ch) {
    return static_cast<char>(std::tolower(ch));
  });
  if (value == "application/json") {
    return true;
  }
  return value.rfind("application/json;", 0) == 0 ||
         value.rfind("application/json ", 0) == 0;
}

bool readBody(mg_connection* conn, std::string& body, int& status) {
  const char* lengthHeader = mg_get_header(conn, "Content-Length");
  if (lengthHeader != nullptr) {
    const std::string lengthText = trim(lengthHeader);
    char* end = nullptr;
    const long long length = std::strtoll(lengthText.c_str(), &end, 10);
    if (end == lengthText.c_str() || *end != '\0' || length < 0) {
      status = 400;
      return false;
    }
    if (static_cast<unsigned long long>(length) > kMaxSaveBytes) {
      status = 413;
      return false;
    }
  }

  char buffer[8192] = {};
  body.clear();
  int read = 0;
  while ((read = mg_read(conn, buffer, sizeof(buffer))) > 0) {
    if (body.size() + static_cast<std::size_t>(read) > kMaxSaveBytes) {
      status = 413;
      return false;
    }
    body.append(buffer, static_cast<std::size_t>(read));
  }
  if (read < 0) {
    status = 400;
    return false;
  }
  return true;
}

bool methodIs(const mg_request_info* info, const char* method) {
  return info != nullptr && info->request_method != nullptr &&
         std::strcmp(info->request_method, method) == 0;
}

std::string localUri(mg_connection* conn) {
  const mg_request_info* info = mg_get_request_info(conn);
  return info != nullptr && info->local_uri != nullptr ? info->local_uri : "";
}

int sendJson(mg_connection* conn, const std::string& body) {
  if (mg_send_http_ok(conn, "application/json; charset=utf-8",
                      static_cast<long long>(body.size())) < 0) {
    return 500;
  }
  if (!body.empty()) {
    mg_write(conn, body.data(), body.size());
  }
  return 200;
}

int sendError(mg_connection* conn, int status, const std::string& message) {
  return mg_send_http_error(conn, status, "%s", message.c_str());
}

int sendNoContent(mg_connection* conn) {
  return mg_send_http_error(conn, 204, "%s", "");
}

}  // namespace

SaveStore::SaveStore(std::filesystem::path dir) : dir_(std::move(dir)) {}

std::unique_ptr<SaveStore> SaveStore::create(const std::filesystem::path& dir,
                                            std::string& error) {
  std::error_code ec;
  std::filesystem::create_directories(dir, ec);
  if (ec) {
    error = "无法创建存档目录：" + dir.u8string() + "（" + ec.message() + "）";
    return nullptr;
  }
  if (!std::filesystem::is_directory(dir, ec)) {
    error = "存档路径不是目录：" + dir.u8string();
    return nullptr;
  }
  return std::unique_ptr<SaveStore>(new SaveStore(dir));
}

int handleList(mg_connection* conn, void* cbdata) {
  SaveStore* store = static_cast<SaveStore*>(cbdata);
  if (store == nullptr) {
    return sendError(conn, 500, "存档目录未初始化");
  }
  if (!methodIs(mg_get_request_info(conn), "GET")) {
    return sendError(conn, 405, "Method Not Allowed");
  }

  std::string json = "{\"slots\":[";
  for (int index = 0; index < 3; ++index) {
    if (index > 0) {
      json += ",";
    }
    std::lock_guard<std::mutex> lock(store->mutexFor(index));
    const std::filesystem::path full = slotFile(store->dir(), index, ".json");
    const std::filesystem::path meta = slotFile(store->dir(), index, ".meta.json");
    std::error_code ec;
    if (!std::filesystem::exists(full, ec)) {
      json += std::string("{\"slot\":\"") + kSlots[index] + "\",\"exists\":false}";
      continue;
    }

    std::string summary;
    std::string error;
    const bool hasSummary = std::filesystem::exists(meta, ec) &&
                            readFile(meta, kMaxMetaBytes, summary, error) &&
                            isValidSummary(summary);
    if (hasSummary) {
      json += std::string("{\"slot\":\"") + kSlots[index] +
              "\",\"exists\":true,\"summary\":" + summary + "}";
    } else {
      json += std::string("{\"slot\":\"") + kSlots[index] +
              "\",\"exists\":true,\"summaryMissing\":true}";
    }
  }
  json += "]}";
  return sendJson(conn, json);
}

int handle(mg_connection* conn, void* cbdata) {
  SaveStore* store = static_cast<SaveStore*>(cbdata);
  if (store == nullptr) {
    return sendError(conn, 500, "存档目录未初始化");
  }

  const std::string uri = localUri(conn);
  if (uri == kSavesList || uri == kSavesPrefix) {
    return handleList(conn, cbdata);
  }
  if (uri.rfind(kSavesPrefix, 0) != 0) {
    return sendError(conn, 404, "未知存档路径");
  }
  const std::string slot = uri.substr(std::strlen(kSavesPrefix));
  if (slot.find('/') != std::string::npos) {
    return sendError(conn, 400, "非法槽位");
  }
  const int index = slotIndex(slot);
  if (index < 0) {
    return sendError(conn, 400, "非法槽位，只允许 slot1/slot2/slot3");
  }

  const std::filesystem::path full = slotFile(store->dir(), index, ".json");
  const std::filesystem::path meta = slotFile(store->dir(), index, ".meta.json");
  const mg_request_info* info = mg_get_request_info(conn);

  if (methodIs(info, "GET")) {
    std::lock_guard<std::mutex> lock(store->mutexFor(index));
    std::error_code ec;
    if (!std::filesystem::exists(full, ec)) {
      return sendError(conn, 404, "存档不存在");
    }
    std::string body;
    std::string error;
    if (!readFile(full, kMaxSaveBytes, body, error)) {
      return sendError(conn, 500, error);
    }
    return sendJson(conn, body);
  }

  if (methodIs(info, "PUT")) {
    if (!hasJsonContentType(conn)) {
      return sendError(conn, 415, "Content-Type 必须是 application/json");
    }
    std::string body;
    int status = 0;
    if (!readBody(conn, body, status)) {
      return sendError(conn, status, status == 413 ? "存档超过 8MB 上限" : "读取请求体失败");
    }
    std::string format;
    std::string version;
    std::string updatedAt;
    std::string metaJson;
    if (!parseEnvelope(body, format, version, updatedAt, metaJson)) {
      return sendError(conn, 400, "存档缺少合法的 format/version/updatedAt/meta");
    }
    const std::string summary = buildSummary(format, version, updatedAt, metaJson);
    if (summary.size() > kMaxMetaBytes) {
      return sendError(conn, 413, "meta 摘要超过 512KB 上限");
    }

    std::lock_guard<std::mutex> lock(store->mutexFor(index));
    std::string error;
    if (!writeAtomic(full, body, error)) {
      return sendError(conn, 500, error);
    }
    if (!writeAtomic(meta, summary, error)) {
      return sendError(conn, 500, "全量存档已写入，但摘要写入失败");
    }
    Logger::instance().debug("存档已写入：" + slot);
    return sendNoContent(conn);
  }

  if (methodIs(info, "DELETE")) {
    std::lock_guard<std::mutex> lock(store->mutexFor(index));
    std::error_code ec;
    std::filesystem::remove(meta, ec);
    if (ec) {
      return sendError(conn, 500, "删除存档摘要失败");
    }
    std::filesystem::remove(full, ec);
    if (ec) {
      return sendError(conn, 500, "删除存档失败");
    }
    Logger::instance().debug("存档已删除：" + slot);
    return sendNoContent(conn);
  }

  return sendError(conn, 405, "Method Not Allowed");
}

}  // namespace game::saves
