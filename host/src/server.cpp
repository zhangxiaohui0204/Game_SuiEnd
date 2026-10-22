#include "server.h"

#include "api.h"
#include "log.h"

#include <cstring>
#include <string>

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

    mg_set_request_handler(context, "/api/health", api::health, this);
    mg_set_request_handler(context, "/api/version", api::version, this);
    mg_set_request_handler(context, "/api/saves", saves::handle, saves_.get());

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
