#pragma once

#include "cli.h"

#include <filesystem>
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
};

}
