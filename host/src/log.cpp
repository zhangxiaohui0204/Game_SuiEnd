#include "log.h"

#include <chrono>
#include <ctime>
#include <iomanip>
#include <iostream>
#include <sstream>

namespace game {
namespace {

std::string timestamp() {
  const auto now = std::chrono::system_clock::now();
  const std::time_t value = std::chrono::system_clock::to_time_t(now);
  std::tm tm{};
#if defined(_WIN32)
  localtime_s(&tm, &value);
#else
  localtime_r(&value, &tm);
#endif
  std::ostringstream out;
  out << std::put_time(&tm, "%Y-%m-%d %H:%M:%S");
  return out.str();
}

}

Logger& Logger::instance() {
  static Logger logger;
  return logger;
}

void Logger::init(const std::filesystem::path& logDir, LogLevel level) {
  std::lock_guard<std::mutex> lock(mutex_);
  level_ = level;
  std::error_code ec;
  std::filesystem::create_directories(logDir, ec);
  if (!ec) {
    file_.open(logDir / "host.log", std::ios::out | std::ios::app);
  }
}

void Logger::setLevel(LogLevel level) {
  std::lock_guard<std::mutex> lock(mutex_);
  level_ = level;
}

void Logger::log(LogLevel level, const std::string& message) {
  std::lock_guard<std::mutex> lock(mutex_);
  if (level < level_) {
    return;
  }
  const std::string line = timestamp() + " [" + toString(level) + "] " + message;
  std::ostream& console = level >= LogLevel::Warn ? std::cerr : std::cout;
  console << line << '\n';
  if (file_.is_open()) {
    file_ << line << '\n';
    file_.flush();
  }
}

void Logger::debug(const std::string& message) { log(LogLevel::Debug, message); }
void Logger::info(const std::string& message) { log(LogLevel::Info, message); }
void Logger::warn(const std::string& message) { log(LogLevel::Warn, message); }
void Logger::error(const std::string& message) { log(LogLevel::Error, message); }

LogLevel parseLogLevel(const std::string& text) {
  if (text == "debug") {
    return LogLevel::Debug;
  }
  if (text == "warn") {
    return LogLevel::Warn;
  }
  if (text == "error") {
    return LogLevel::Error;
  }
  return LogLevel::Info;
}

const char* toString(LogLevel level) {
  switch (level) {
    case LogLevel::Debug:
      return "DEBUG";
    case LogLevel::Info:
      return "INFO";
    case LogLevel::Warn:
      return "WARN";
    case LogLevel::Error:
      return "ERROR";
  }
  return "INFO";
}

}
