#pragma once

#include <filesystem>
#include <string>

namespace game {

struct Options {
  int port = 8080;
  bool noBrowser = false;
  bool dev = false;
  /** 便携模式：存档放 exe/saves，不写用户数据目录。 */
  bool portable = false;
  bool showHelp = false;
  bool showVersion = false;
  std::string logLevel = "info";
  std::filesystem::path root;
  std::filesystem::path savesDir;
};

bool parseOptions(int argc, char** argv, Options& out, std::string& error);
void printUsage();

}
