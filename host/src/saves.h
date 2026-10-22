#pragma once

#include <array>
#include <cstddef>
#include <filesystem>
#include <memory>
#include <mutex>
#include <string>

struct mg_connection;

namespace game::saves {

/**
 * 存档目录与槽位锁（P1-10a）。
 * 宿主只负责文件存取与槽位白名单校验，不解析 GameState。
 */
class SaveStore {
 public:
  static std::unique_ptr<SaveStore> create(const std::filesystem::path& dir,
                                           std::string& error);
  const std::filesystem::path& dir() const { return dir_; }
  std::mutex& mutexFor(int index) { return mutexes_[static_cast<std::size_t>(index)]; }

 private:
  explicit SaveStore(std::filesystem::path dir);
  std::filesystem::path dir_;
  std::array<std::mutex, 3> mutexes_;
};

int handle(mg_connection* conn, void* cbdata);

}
