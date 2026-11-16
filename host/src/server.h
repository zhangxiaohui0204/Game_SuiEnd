#pragma once

#include "cli.h"
#include "saves.h"

#include <filesystem>
#include <memory>
#include <string>

struct mg_context;

namespace game {

class Server {
 public:
  bool start(const Options& options, const std::filesystem::path& root,
             std::string& error);
  void stop();
  int port() const { return port_; }
  bool reusedExisting() const { return reusedExisting_; }

 private:
  mg_context* context_ = nullptr;
  int port_ = 0;
  bool reusedExisting_ = false;
  std::unique_ptr<saves::SaveStore> saves_;
  std::filesystem::path staticRoot_;  ///< 静态资源根目录（canonical），供静态 handler 使用
  std::string saveDirUtf8_;           ///< /api/health 返回给前端显示的存档目录
};

}
