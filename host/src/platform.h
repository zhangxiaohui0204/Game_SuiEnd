#pragma once

#include <filesystem>
#include <string>

namespace game {

std::filesystem::path executableDir(const char* argv0);
bool openBrowser(const std::string& url);
/** 原子替换文件：POSIX 用 rename 覆盖，Windows 用 MoveFileExW。 */
bool replaceFile(const std::filesystem::path& from, const std::filesystem::path& to);
void installSignalHandlers();
void waitForShutdown();
bool isShutdownRequested();

}
