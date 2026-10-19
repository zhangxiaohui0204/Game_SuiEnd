#pragma once

#include <filesystem>
#include <fstream>
#include <mutex>
#include <string>

namespace game {

enum class LogLevel { Debug = 0, Info = 1, Warn = 2, Error = 3 };

class Logger {
 public:
  static Logger& instance();

  void init(const std::filesystem::path& logDir, LogLevel level);
  void setLevel(LogLevel level);
  void log(LogLevel level, const std::string& message);
  void debug(const std::string& message);
  void info(const std::string& message);
  void warn(const std::string& message);
  void error(const std::string& message);

 private:
  Logger() = default;

  std::mutex mutex_;
  std::ofstream file_;
  LogLevel level_ = LogLevel::Info;
};

LogLevel parseLogLevel(const std::string& text);
const char* toString(LogLevel level);

}
