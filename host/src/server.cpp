/**
 * 宿主 HTTP 服务（CivetWeb 1.15 宿主）。
 *
 * 路由优先级：先注册 /api/ 下各接口（精确/前缀）与存档 handler，最后注册 "/"
 * 静态资源兜底。CivetWeb 的匹配顺序是「精确匹配 → uri + '/' 前缀匹配 → 通配模式
 * 匹配」，因此 /api/saves/slot1 必然落到存档 handler，不会被静态兜底抢走；
 * 未注册的 /api/ 路径由静态 handler 显式返回 404，API 契约保持不变。
 *
 * 静态缓存分层（P4-07 Task 3，
 * docs/superpowers/specs/2026-10-27-p4-07-performance-cache-design.md §3.4）：
 * - /assets/ 与 /portraits/ 下的文件 → Cache-Control: public, max-age=31536000, immutable
 * - /data/ 下的 .json 文件           → Cache-Control: public, max-age=604800
 * - /、/index.html、SPA 回落路径      → Cache-Control: no-cache, must-revalidate
 * no-cache 类的缓存头由 mg_start 的 static_file_cache_control 统一提供，仍走
 * CivetWeb 原生静态托管（保留 ETag/Last-Modified/304）；长/短缓存类由
 * static_files.cpp 自行输出，避免 CivetWeb 默认头（static_file_max_age=3600）
 * 与自定义头重复。
 *
 * 路径校验：请求 URI 解码后与静态根拼接并做 weakly_canonical 归一化，结果必须
 * 仍在静态根之内，否则 404；目录请求 404（不开启目录列举）。详见 static_files.cpp。
 */
#include "server.h"

#include "api.h"
#include "log.h"
#include "static_files.h"

#include <cstring>
#include <string>
#include <system_error>

#include "civetweb.h"

namespace game {
namespace {

bool probeHealth(int port) {
  char error[256] = {};
  mg_connection* conn = mg_download(
      "127.0.0.1", port, 0, error, sizeof(error),
      "GET /api/health HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n");
  if (conn == nullptr) {
    return false;
  }
  char buffer[512] = {};
  const int read = mg_read(conn, buffer, sizeof(buffer) - 1);
  mg_close_connection(conn);
  return read > 0 && std::strstr(buffer, "\"app\":\"sui-end\"") != nullptr;
}

}

bool Server::start(const Options& options, const std::filesystem::path& root,
                   std::string& error) {
  const std::string rootUtf8 = root.u8string();
  const std::filesystem::path savesDir =
      options.savesDir.empty() ? std::filesystem::current_path() / "saves"
                               : options.savesDir;
  saves_ = saves::SaveStore::create(savesDir, error);
  if (!saves_) {
    return false;
  }
  saveDirUtf8_ = savesDir.u8string();

  std::error_code canonicalEc;
  staticRoot_ = std::filesystem::weakly_canonical(root, canonicalEc);
  if (canonicalEc) {
    staticRoot_ = root;
  }

  for (int candidate = options.port; candidate <= options.port + 10 && candidate <= 65535;
       ++candidate) {
    const std::string listen = "127.0.0.1:" + std::to_string(candidate);
    const char* civetOptions[] = {
        "document_root", rootUtf8.c_str(),
        "listening_ports", listen.c_str(),
        "num_threads", "4",
        "enable_directory_listing", "no",
        "request_timeout_ms", "30000",
        "enable_keep_alive", "yes",
        // 静态托管的默认缓存头：no-cache 类资源（/、/index.html、SPA 回落）
        // 直接由 CivetWeb 输出该头，避免出现重复的 Cache-Control。
        "static_file_cache_control", "no-cache, must-revalidate",
        nullptr};

    mg_context* context = mg_start(nullptr, this, civetOptions);
    if (context == nullptr) {
      if (probeHealth(candidate)) {
        reusedExisting_ = true;
        port_ = candidate;
        Logger::instance().info("检测到已运行的实例，端口 " + std::to_string(candidate));
        return true;
      }
      continue;
    }

    mg_set_request_handler(context, "/api/health", api::health, &saveDirUtf8_);
    mg_set_request_handler(context, "/api/version", api::version, this);
    mg_set_request_handler(context, "/api/saves", saves::handle, saves_.get());
    // 静态资源兜底：/api/* 已由上面的精确/前缀 handler 优先命中。
    mg_set_request_handler(context, "/", static_files::handle, &staticRoot_);

    context_ = context;
    port_ = candidate;
    Logger::instance().info("宿主监听 http://127.0.0.1:" + std::to_string(port_));
    return true;
  }

  error = "端口 " + std::to_string(options.port) + " 至 " +
          std::to_string(options.port + 10) + " 均不可用";
  return false;
}

void Server::stop() {
  if (context_ != nullptr) {
    mg_stop(context_);
    context_ = nullptr;
    port_ = 0;
  }
  saves_.reset();
}

}
