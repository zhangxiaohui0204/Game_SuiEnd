#include "api.h"

#include "version.h"

#include <cstring>
#include <string>

#include "civetweb.h"

namespace game::api {
namespace {

bool isGet(const mg_connection* conn) {
  const mg_request_info* info = mg_get_request_info(conn);
  return info != nullptr && info->request_method != nullptr &&
         std::strcmp(info->request_method, "GET") == 0;
}

int sendJson(mg_connection* conn, const std::string& body) {
  if (!isGet(conn)) {
    return mg_send_http_error(conn, 405, "Method Not Allowed");
  }
  if (mg_send_http_ok(conn, "application/json; charset=utf-8",
                      static_cast<long long>(body.size())) < 0) {
    return 500;
  }
  mg_write(conn, body.data(), body.size());
  return 200;
}

}

int health(mg_connection* conn, void*) {
  const std::string body =
      std::string("{\"app\":\"sui-end\",\"status\":\"ok\",\"version\":\"") +
      kVersion + "\"}";
  return sendJson(conn, body);
}

int version(mg_connection* conn, void*) {
  const std::string body =
      std::string("{\"version\":\"") + kVersion +
      "\",\"buildDate\":\"" + kBuildDate + "\"}";
  return sendJson(conn, body);
}

}
