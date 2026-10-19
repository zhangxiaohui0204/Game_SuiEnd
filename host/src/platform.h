#pragma once

#include <filesystem>
#include <string>

namespace game {

std::filesystem::path executableDir(const char* argv0);
bool openBrowser(const std::string& url);
void installSignalHandlers();
void waitForShutdown();
bool isShutdownRequested();

}
