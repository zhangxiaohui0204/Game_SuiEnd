#include "static_files.h"

#include <system_error>

namespace game {

bool validateRoot(const std::filesystem::path& root, std::string& error) {
  std::error_code ec;
  if (!std::filesystem::exists(root, ec)) {
    error = "静态资源目录不存在：" + root.u8string();
    return false;
  }
  if (!std::filesystem::is_directory(root, ec)) {
    error = "静态资源路径不是目录：" + root.u8string();
    return false;
  }
  if (!std::filesystem::exists(root / "index.html", ec)) {
    error = "静态资源目录缺少 index.html：" + root.u8string();
    return false;
  }
  return true;
}

}
