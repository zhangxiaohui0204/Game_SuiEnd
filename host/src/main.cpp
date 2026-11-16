#include "cli.h"
#include "log.h"
#include "paths.h"
#include "platform.h"
#include "server.h"
#include "static_files.h"
#include "version.h"

#include <filesystem>
#include <iostream>
#include <string>

#include "civetweb.h"

int main(int argc, char** argv) {
  using namespace game;

  Options options;
  std::string error;
  if (!parseOptions(argc, argv, options, error)) {
    std::cerr << error << "\n\n";
    printUsage();
    return 2;
  }
  if (options.showHelp) {
    printUsage();
    return 0;
  }
  if (options.showVersion) {
    std::cout << kVersion << '\n';
    return 0;
  }

  const std::filesystem::path exeDir = executableDir(argc > 0 ? argv[0] : nullptr);
  const std::filesystem::path root =
      options.root.empty() ? exeDir / "web" : std::filesystem::absolute(options.root);
  const paths::SaveDirInfo saveInfo =
      paths::prepareSaveDir(exeDir, options.savesDir, options.portable);
  options.savesDir = saveInfo.dir;

  Logger::instance().init(exeDir / "logs", parseLogLevel(options.logLevel));
  Logger::instance().info(std::string("隋末·天下 宿主 v") + kVersion + " (" + kBuildDate + ")");
  Logger::instance().info("存档目录：" + options.savesDir.u8string());
  if (!saveInfo.importedFrom.empty()) {
    Logger::instance().info("已从 " + saveInfo.importedFrom.u8string() + " 导入 " +
                            std::to_string(saveInfo.importedFiles) + " 个存档文件");
  }

  if (!validateRoot(root, error)) {
    Logger::instance().error(error);
    return 2;
  }

  installSignalHandlers();
  mg_init_library(MG_FEATURES_DEFAULT);

  Server server;
  if (!server.start(options, root, error)) {
    Logger::instance().error(error);
    mg_exit_library();
    return 2;
  }

  const std::string url = "http://127.0.0.1:" + std::to_string(server.port()) + "/";

  if (server.reusedExisting()) {
    Logger::instance().info("已有实例在运行，直接打开：" + url);
    if (!options.noBrowser && !openBrowser(url)) {
      Logger::instance().warn("无法自动打开浏览器，请手动访问上面的地址");
    }
    mg_exit_library();
    return 0;
  }

  Logger::instance().info("游戏地址：" + url);
  if (!options.noBrowser && !openBrowser(url)) {
    Logger::instance().warn("无法自动打开浏览器，请手动访问上面的地址");
  }

  waitForShutdown();
  Logger::instance().info("正在关闭宿主 ...");
  server.stop();
  mg_exit_library();
  return 0;
}
