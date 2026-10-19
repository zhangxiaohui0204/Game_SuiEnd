#pragma once

#include <filesystem>
#include <string>

namespace game {

bool validateRoot(const std::filesystem::path& root, std::string& error);

}
