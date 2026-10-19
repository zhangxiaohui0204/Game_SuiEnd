#pragma once

struct mg_connection;

namespace game::api {

int health(mg_connection* conn, void* cbdata);
int version(mg_connection* conn, void* cbdata);

}
