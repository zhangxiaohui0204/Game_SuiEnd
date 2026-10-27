#pragma once

#include <filesystem>
#include <string>

struct mg_connection;

namespace game {

/** 校验静态资源目录存在、是目录且含 index.html。 */
bool validateRoot(const std::filesystem::path& root, std::string& error);

/**
 * 静态资源 handler（注册在 CivetWeb 的 "/" 兜底路径上）。
 * cbdata 指向静态根目录（canonical 后的 document_root），其生命周期必须与
 * mg_context 一致；实现见 static_files.cpp 顶部注释（缓存分层与路径校验）。
 */
namespace static_files {

int handle(mg_connection* conn, void* cbdata);

}

}
