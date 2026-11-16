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

std::string jsonEscape(const std::string& text) {
  std::string out;
  out.reserve(text.size() + 8);
  for (const char ch : text) {
    switch (ch) {
      case '"':
        out += "\\\"";
        break;
      case '\\':
        out += "\\\\";
        break;
      case '\n':
        out += "\\n";
        break;
      case '\r':
        out += "\\r";
        break;
      case '\t':
        out += "\\t";
        break;
      default:
        out += ch;
        break;
    }
  }
  return out;
}

}

int health(mg_connection* conn, void* cbdata) {
  const auto* saveDir = static_cast<const std::string*>(cbdata);
  const std::string body =
      std::string("{\"app\":\"sui-end\",\"status\":\"ok\",\"version\":\"") + kVersion +
      "\",\"saveDir\":\"" + jsonEscape(saveDir != nullptr ? *saveDir : "") + "\"}";
  return sendJson(conn, body);
}

int version(mg_connection* conn, void*) {
  const std::string body =
      std::string("{\"version\":\"") + kVersion +
      "\",\"buildDate\":\"" + kBuildDate + "\"}";
  return sendJson(conn, body);
}

}
