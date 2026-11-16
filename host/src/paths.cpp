#include "paths.h"

#include <cstdlib>
#include <optional>
#include <vector>

namespace game::paths {
namespace {

namespace fs = std::filesystem;

bool hasSlotFiles(const fs::path& dir) {
  std::error_code ec;
  if (!fs::is_directory(dir, ec) || ec) {
    return false;
  }
  for (fs::directory_iterator it(dir, ec), end; !ec && it != end; it.increment(ec)) {
    if (!it->is_regular_file(ec) || ec) {
      continue;
    }
    const fs::path& file = it->path();
    if (file.extension() == ".json" && file.filename().u8string().rfind("slot", 0) == 0) {
      return true;
    }
  }
  return false;
}

std::optional<fs::file_time_type> newestSlotTime(const fs::path& dir) {
  std::error_code ec;
  if (!fs::is_directory(dir, ec) || ec) {
    return std::nullopt;
  }
  std::optional<fs::file_time_type> newest;
  for (fs::directory_iterator it(dir, ec), end; !ec && it != end; it.increment(ec)) {
    if (!it->is_regular_file(ec) || ec) {
      continue;
    }
    const fs::path& file = it->path();
    if (file.extension() != ".json" || file.filename().u8string().rfind("slot", 0) != 0) {
      continue;
    }
    std::error_code timeEc;
    const auto time = fs::last_write_time(file, timeEc);
    if (timeEc) {
      continue;
    }
    if (!newest || time > *newest) {
      newest = time;
    }
  }
  return newest;
}

/** 用户数据目录；取不到环境变量时返回空路径，由调用方回退到便携目录。 */
fs::path userDataDir() {
#ifdef _WIN32
  const wchar_t* local = _wgetenv(L"LOCALAPPDATA");
  if (local != nullptr && *local != L'\0') {
    return fs::path(local) / "SuiEnd" / "saves";
  }
  return {};
#elif defined(__APPLE__)
  const char* home = std::getenv("HOME");
  if (home != nullptr && *home != '\0') {
    return fs::path(home) / "Library" / "Application Support" / "SuiEnd" / "saves";
  }
  return {};
#else
  const char* xdg = std::getenv("XDG_DATA_HOME");
  if (xdg != nullptr && *xdg != '\0') {
    return fs::path(xdg) / "sui-end" / "saves";
  }
  const char* home = std::getenv("HOME");
  if (home != nullptr && *home != '\0') {
    return fs::path(home) / ".local" / "share" / "sui-end" / "saves";
  }
  return {};
#endif
}

/** 旧档候选：exe/saves 与同层 sui-end-* 发布目录下的 saves。 */
std::vector<fs::path> legacySources(const fs::path& exeDir) {
  std::vector<fs::path> sources;
  sources.push_back(exeDir / "saves");

  const fs::path parent = exeDir.parent_path();
  if (parent.empty()) {
    return sources;
  }
  std::error_code ec;
  for (fs::directory_iterator it(parent, ec), end; !ec && it != end; it.increment(ec)) {
    if (!it->is_directory(ec) || ec) {
      continue;
    }
    if (it->path() == exeDir) {
      continue;
    }
    const std::string name = it->path().filename().u8string();
    if (name.rfind("sui-end-", 0) != 0) {
      continue;
    }
    sources.push_back(it->path() / "saves");
  }
  return sources;
}

int copySlots(const fs::path& from, const fs::path& to) {
  int copied = 0;
  std::error_code ec;
  for (fs::directory_iterator it(from, ec), end; !ec && it != end; it.increment(ec)) {
    if (!it->is_regular_file(ec) || ec) {
      continue;
    }
    const fs::path& file = it->path();
    if (file.extension() != ".json" || file.filename().u8string().rfind("slot", 0) != 0) {
      continue;
    }
    std::error_code copyEc;
    if (fs::copy_file(file, to / file.filename(), fs::copy_options::skip_existing, copyEc) &&
        !copyEc) {
      ++copied;
    }
  }
  return copied;
}

}  // namespace

SaveDirInfo prepareSaveDir(const fs::path& exeDir, const fs::path& explicitDir,
                           bool portable) {
  SaveDirInfo info;
  bool useDefaultDir = false;

  if (!explicitDir.empty()) {
    info.dir = fs::absolute(explicitDir);
  } else if (portable) {
    info.dir = exeDir / "saves";
  } else {
    const fs::path userDir = userDataDir();
    if (userDir.empty()) {
      info.dir = exeDir / "saves";
    } else {
      info.dir = userDir;
      useDefaultDir = true;
    }
  }

  std::error_code ec;
  fs::create_directories(info.dir, ec);
  if (!useDefaultDir || hasSlotFiles(info.dir)) {
    return info;
  }

  // 首次使用用户数据目录：从 exe/saves 或同层旧版本目录挑最新的一份导入。
  std::optional<fs::path> bestSource;
  fs::file_time_type bestTime{};
  for (const fs::path& source : legacySources(exeDir)) {
    if (source == info.dir) {
      continue;
    }
    const auto time = newestSlotTime(source);
    if (!time) {
      continue;
    }
    if (!bestSource || *time > bestTime) {
      bestSource = source;
      bestTime = *time;
    }
  }
  if (bestSource) {
    info.importedFrom = *bestSource;
    info.importedFiles = copySlots(*bestSource, info.dir);
  }
  return info;
}

}  // namespace game::paths
