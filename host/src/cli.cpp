#include "cli.h"

#include <cstdlib>
#include <iostream>
#include <string_view>

namespace game {
namespace {

bool parseInt(std::string_view text, int& out) {
  if (text.empty()) {
    return false;
  }
  char* end = nullptr;
  const std::string value(text);
  const long parsed = std::strtol(value.c_str(), &end, 10);
  if (end == value.c_str() || *end != '\0' || parsed < 1 || parsed > 65535) {
    return false;
  }
  out = static_cast<int>(parsed);
  return true;
}

bool takeValue(int argc, char** argv, int& index, std::string_view arg,
               std::string_view name, std::string& out, std::string& error) {
  const std::string prefix = std::string(name) + "=";
  if (arg.rfind(prefix, 0) == 0) {
    out = std::string(arg.substr(prefix.size()));
    return true;
  }
  if (arg == name) {
    if (index + 1 >= argc) {
      error = "缺少参数值：" + std::string(name);
      return false;
    }
    out = argv[++index];
    return true;
  }
  return false;
}

}

bool parseOptions(int argc, char** argv, Options& out, std::string& error) {
  for (int i = 1; i < argc; ++i) {
    const std::string_view arg = argv[i];

    std::string value;
    if (takeValue(argc, argv, i, arg, "--port", value, error)) {
      if (!parseInt(value, out.port)) {
        error = "端口必须是 1-65535 的整数：" + value;
        return false;
      }
      continue;
    }
    if (!error.empty()) {
      return false;
    }
    if (takeValue(argc, argv, i, arg, "--root", value, error)) {
      out.root = value;
      continue;
    }
    if (!error.empty()) {
      return false;
    }
    if (takeValue(argc, argv, i, arg, "--saves", value, error)) {
      out.savesDir = value;
      continue;
    }
    if (!error.empty()) {
      return false;
    }
    if (takeValue(argc, argv, i, arg, "--log-level", value, error)) {
      out.logLevel = value;
      continue;
    }
    if (!error.empty()) {
      return false;
    }

    if (arg == "--no-browser") {
      out.noBrowser = true;
    } else if (arg == "--portable") {
      out.portable = true;
    } else if (arg == "--dev") {
      out.dev = true;
    } else if (arg == "--help" || arg == "-h") {
      out.showHelp = true;
    } else if (arg == "--version" || arg == "-v") {
      out.showVersion = true;
    } else {
      error = "未知参数：" + std::string(arg);
      return false;
    }
  }
  return true;
}

void printUsage() {
  std::cout
      << "隋末·天下 本地宿主\n\n"
      << "用法：sui-end-host [选项]\n\n"
      << "  --port <端口>       起始端口，默认 8080；占用时自动尝试后 10 个\n"
      << "  --root <目录>       静态资源目录，默认 <可执行文件>/web\n"
      << "  --saves <目录>      存档目录，优先级最高\n"
      << "  --portable          便携模式：存档放 <可执行文件>/saves\n"
      << "                      默认存档目录：Windows %LOCALAPPDATA%/SuiEnd/saves，\n"
      << "                      Linux ~/.local/share/sui-end/saves，macOS ~/Library/Application Support/SuiEnd/saves\n"
      << "  --no-browser        不自动打开浏览器\n"
      << "  --dev               开发模式（禁用静态缓存）\n"
      << "  --log-level <级别>  debug|info|warn|error，默认 info\n"
      << "  -h, --help          显示帮助\n"
      << "  -v, --version       显示版本\n";
}

}
