/**
 * 静态资源托管与缓存分层（P4-07 Task 3，
 * docs/superpowers/specs/2026-10-27-p4-07-performance-cache-design.md §3.4）。
 *
 * 缓存分层（Cache-Control，仅 GET/HEAD 生效）：
 * - /assets/ 与 /portraits/ 下的文件：public, max-age=31536000, immutable
 *   （文件名带内容 hash，可长缓存）；
 * - /data/ 下的 .json 文件：public, max-age=604800（配置数据，一周短缓存）；
 * - 其余（/、/index.html、SPA 回落）：no-cache, must-revalidate（版本更新立即生效）；
 * - 未注册的 /api/ 路径：404，不做静态回落。
 *
 * 路径校验（本文件自行完成，不依赖 CivetWeb 默认托管）：
 * 1. 先按方法过滤（只允许 GET/HEAD）；
 * 2. 对 local_uri 做 URL 解码（CivetWeb 只做了 remove_dot_segments，未解码，
 *    因此 %2e%2e%2f 形态只能在此处拦下）；
 * 3. 解码结果与静态根拼接后做 weakly_canonical 归一化，再按路径分量逐级比较，
 *    必须仍位于静态根之内，否则 404；不做目录列举，目录直接 404；
 * 4. 文件不存在时，资源前缀（/assets|/data|/portraits）或带扩展名的路径一律
 *    404，其余无扩展名的路径回落到 index.html（兼容前端 Hash 路由）。
 *
 * 实现取舍：CivetWeb 的 handle_static_file_request 会**无条件**写入自己的
 * Cache-Control（默认 static_file_max_age=3600），若再用 mg_send_mime_file2 的
 * additional_headers 追加自定义头就会出现重复的 Cache-Control（RFC 9111 视为
 * 无效，且 304 分支根本不会带上 additional_headers）。因此按类分流：
 * - no-cache 类：交回 CivetWeb 静态托管（缓存头由 mg_start 的
 *   static_file_cache_control 统一提供），保留其 ETag/Last-Modified/304/Range；
 * - 长/短缓存类：由本文件用 mg_response_header_* 自行输出唯一的 Cache-Control，
 *   再以 mg_send_file_body 发送实体（这些文件按内容 hash 命名，不需要 ETag 校验）。
 */
#include "static_files.h"

#include <algorithm>
#include <cctype>
#include <cstdint>
#include <cstring>
#include <string>
#include <system_error>

#include "civetweb.h"

namespace game {
namespace {

constexpr const char* kApiPrefix = "/api/";
constexpr const char* kAssetsPrefix = "/assets/";
constexpr const char* kDataPrefix = "/data/";
constexpr const char* kPortraitsPrefix = "/portraits/";
constexpr const char* kIndexFile = "index.html";

constexpr const char* kLongCache = "public, max-age=31536000, immutable";
constexpr const char* kShortCache = "public, max-age=604800";
constexpr const char* kNoCacheHeader = "no-cache, must-revalidate";
constexpr const char* kUnknownMime = "application/octet-stream";

/** 缓存分层类别。 */
enum class CachePolicy {
  kNoCache,
  kLongCache,
  kShortCache,
};

struct MimeEntry {
  const char* extension;
  const char* type;
};

/** 静态资源 MIME 表；未列出的扩展名一律按 application/octet-stream 处理。 */
const MimeEntry kMimeTable[] = {
    {".html", "text/html"},
    {".htm", "text/html"},
    {".js", "application/javascript"},
    {".mjs", "application/javascript"},
    {".css", "text/css"},
    {".json", "application/json"},
    {".map", "application/json"},
    {".svg", "image/svg+xml"},
    {".png", "image/png"},
    {".webp", "image/webp"},
    {".ico", "image/x-icon"},
    {".woff2", "application/font-woff2"},
    {".txt", "text/plain"},
};

int sendError(mg_connection* conn, int status, const char* message) {
  return mg_send_http_error(conn, status, "%s", message);
}

bool methodIs(const mg_request_info* info, const char* method) {
  return info != nullptr && info->request_method != nullptr &&
         std::strcmp(info->request_method, method) == 0;
}

bool hasPrefix(const std::string& path, const char* prefix) {
  return path.rfind(prefix, 0) == 0;
}

bool endsWithJson(const std::string& path) {
  constexpr std::size_t kJsonLength = 5;
  return path.size() >= kJsonLength &&
         path.compare(path.size() - kJsonLength, kJsonLength, ".json") == 0;
}

/** 末段是否带扩展名（用于区分「静态文件请求」与「前端路由」）。 */
bool hasExtension(const std::string& path) {
  const std::size_t slash = path.find_last_of('/');
  const std::string name = slash == std::string::npos ? path : path.substr(slash + 1);
  const std::size_t dot = name.find_last_of('.');
  return dot != std::string::npos && dot > 0 && dot + 1 < name.size();
}

bool isResourceScope(const std::string& path) {
  return hasPrefix(path, kAssetsPrefix) || hasPrefix(path, kDataPrefix) ||
         hasPrefix(path, kPortraitsPrefix);
}

CachePolicy classify(const std::string& path) {
  if (hasPrefix(path, kAssetsPrefix) || hasPrefix(path, kPortraitsPrefix)) {
    return CachePolicy::kLongCache;
  }
  if (hasPrefix(path, kDataPrefix) && endsWithJson(path)) {
    return CachePolicy::kShortCache;
  }
  return CachePolicy::kNoCache;
}

const char* cacheControlOf(CachePolicy policy) {
  switch (policy) {
    case CachePolicy::kLongCache: {
      return kLongCache;
    }
    case CachePolicy::kShortCache: {
      return kShortCache;
    }
    case CachePolicy::kNoCache: {
      return kNoCacheHeader;
    }
    default: {
      return kNoCacheHeader;
    }
  }
}

/** URL 解码 local_uri；解码失败或路径为空时返回空串（调用方按非法路径处理）。 */
std::string decodePath(const mg_request_info* info) {
  if (info == nullptr || info->local_uri == nullptr) {
    return std::string();
  }
  const std::string raw(info->local_uri);
  if (raw.empty()) {
    return std::string();
  }
  std::string decoded(raw.size(), '\0');
  const int length = mg_url_decode(raw.c_str(), static_cast<int>(raw.size()), &decoded[0],
                                   static_cast<int>(decoded.size()) + 1, 0);
  if (length < 0) {
    return std::string();
  }
  decoded.resize(static_cast<std::size_t>(length));
  return decoded;
}

/** 归一化后的路径是否仍在静态根之内（按路径分量逐级比较，避免 /web 与 /web-old 误判）。 */
bool isInsideRoot(const std::filesystem::path& resolved, const std::filesystem::path& root) {
  auto rootPart = root.begin();
  auto pathPart = resolved.begin();
  for (; rootPart != root.end(); ++rootPart, ++pathPart) {
    if (pathPart == resolved.end() || *pathPart != *rootPart) {
      return false;
    }
  }
  return true;
}

std::string lowerExtension(const std::filesystem::path& file) {
  std::string extension = file.extension().u8string();
  std::transform(extension.begin(), extension.end(), extension.begin(),
                 [](unsigned char ch) { return static_cast<char>(std::tolower(ch)); });
  return extension;
}

const char* mimeTypeOf(const std::filesystem::path& file) {
  const std::string extension = lowerExtension(file);
  for (const MimeEntry& entry : kMimeTable) {
    if (extension == entry.extension) {
      return entry.type;
    }
  }
  return kUnknownMime;
}

/** 长/短缓存类：自行输出唯一的 Cache-Control（CivetWeb 不参与该路径）。 */
int sendWithCacheControl(mg_connection* conn, const std::filesystem::path& file,
                         CachePolicy policy, bool isHead) {
  std::error_code ec;
  const std::uintmax_t size = std::filesystem::file_size(file, ec);
  if (ec) {
    return sendError(conn, 404, "资源不存在");
  }
  const std::string filePath = file.u8string();
  const std::string length = std::to_string(size);
  const char* mimeType = mimeTypeOf(file);

  if (mg_response_header_start(conn, 200) < 0) {
    return 500;
  }
  mg_response_header_add(conn, "Cache-Control", cacheControlOf(policy), -1);
  mg_response_header_add(conn, "Content-Type", mimeType, -1);
  mg_response_header_add(conn, "Content-Length", length.c_str(), -1);
  if (mg_response_header_send(conn) < 0) {
    return 500;
  }
  if (!isHead && mg_send_file_body(conn, filePath.c_str()) < 0) {
    return 500;
  }
  return 200;
}

/** no-cache 类：交回 CivetWeb 托管，缓存头由 static_file_cache_control 统一配置。 */
int sendThroughCivetWeb(mg_connection* conn, const std::filesystem::path& file) {
  const std::string filePath = file.u8string();
  mg_send_mime_file2(conn, filePath.c_str(), nullptr, nullptr);
  return 200;
}

}

bool validateRoot(const std::filesystem::path& root, std::string& error) {
  std::error_code ec;
  if (!std::filesystem::exists(root, ec)) {
    error = "静态资源目录不存在：" + root.u8string();
    return false;
  }
  if (!std::filesystem::is_directory(root, ec)) {
    error = "静态资源路径不是目录：" + root.u8string();
    return false;
  }
  if (!std::filesystem::exists(root / kIndexFile, ec)) {
    error = "静态资源目录缺少 index.html：" + root.u8string();
    return false;
  }
  return true;
}

namespace static_files {

int handle(mg_connection* conn, void* cbdata) {
  const std::filesystem::path* root =
      static_cast<const std::filesystem::path*>(cbdata);
  const mg_request_info* info = mg_get_request_info(conn);
  if (root == nullptr || info == nullptr || root->empty()) {
    return sendError(conn, 500, "静态资源根目录未初始化");
  }

  const bool isGet = methodIs(info, "GET");
  const bool isHead = methodIs(info, "HEAD");
  if (!isGet && !isHead) {
    return sendError(conn, 405, "Method Not Allowed");
  }

  const std::string decoded = decodePath(info);
  if (decoded.empty() || decoded.front() != '/' ||
      decoded.find('\0') != std::string::npos) {
    return sendError(conn, 404, "非法路径");
  }
  // 未注册的 /api/* 不走静态回落，保持 API 契约（404 而非 index.html）。
  if (hasPrefix(decoded, kApiPrefix)) {
    return sendError(conn, 404, "未知 API 路径");
  }

  std::error_code ec;
  const std::filesystem::path resolved =
      std::filesystem::weakly_canonical(*root / std::filesystem::path(decoded.substr(1)), ec);
  if (ec || !isInsideRoot(resolved, *root)) {
    return sendError(conn, 404, "资源不存在");
  }

  const CachePolicy policy = classify(decoded);
  std::error_code statusEc;
  const bool isRegular = std::filesystem::is_regular_file(resolved, statusEc);
  if (!isRegular) {
    std::error_code dirEc;
    const bool isDirectory = std::filesystem::is_directory(resolved, dirEc);
    if (isDirectory && resolved != *root) {
      return sendError(conn, 404, "资源不存在");  // 不做目录列举
    }
    if (!isDirectory && (isResourceScope(decoded) || hasExtension(decoded))) {
      return sendError(conn, 404, "资源不存在");
    }
    // "/" 与其余无扩展名路径（Hash 路由）回落到 index.html。
    return sendThroughCivetWeb(conn, *root / kIndexFile);
  }

  if (policy == CachePolicy::kNoCache) {
    return sendThroughCivetWeb(conn, resolved);
  }
  return sendWithCacheControl(conn, resolved, policy, isHead);
}

}

}
