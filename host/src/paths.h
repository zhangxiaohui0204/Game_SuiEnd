#pragma once

#include <filesystem>
#include <string>

namespace game::paths {

/** 存档目录解析结果：dir 为最终目录；importedFrom 非空表示做过一次旧档导入。 */
struct SaveDirInfo {
  std::filesystem::path dir;
  std::filesystem::path importedFrom;
  int importedFiles = 0;
};

/**
 * 解析存档目录：
 * - 显式 --saves 优先；
 * - --portable 用 exe/saves；
 * - 否则用用户数据目录（Windows: %LOCALAPPDATA%/SuiEnd/saves）。
 *
 * 使用用户数据目录且目录内还没有 slot 文件时，会从 exe/saves 或同层旧版本目录
 * 复制存档（只复制、不覆盖、不删除），返回导入来源与数量。
 */
SaveDirInfo prepareSaveDir(const std::filesystem::path& exeDir,
                           const std::filesystem::path& explicitDir, bool portable);

}
