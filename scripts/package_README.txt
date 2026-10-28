隋末·天下
========

单机、回合制、历史模拟 SLG。解压即玩，不需要安装 Node.js 或 CMake。

启动
----

Windows:
  双击 sui-end-host.exe

Linux:
  ./sui-end-host

启动后会自动打开浏览器。若没有自动打开，请手动访问：
  http://127.0.0.1:8080/

默认端口 8080；被占用时会自动尝试 8081–8090。
只想启动服务、不自动开浏览器：
  sui-end-host --no-browser --port 9000

目录
----

  sui-end-host(.exe)  本地宿主
  web/                游戏前端资源，请勿删除
  saves/              存档目录
  logs/               运行日志，首次启动自动创建
  README.txt          本文件

存档
----

存档位于 saves/ 下的 3 个槽位：
  slot1.json / slot1.meta.json
  slot2.json / slot2.meta.json
  slot3.json / slot3.meta.json

升级版本时请保留 saves/ 目录。游戏支持 v1 存档迁移到 v2，
损坏档会在主菜单提示删除。

常见问题
--------

1. 页面打不开：
   查看 logs/ 最新日志，确认 8080–8090 端口未被占用。

2. 浏览器打开但显示旧版本：
   刷新页面；如仍无效，确认 web/ 目录完整。

3. 防病毒软件拦截：
   本地宿主只监听 127.0.0.1，不对外网开放。

版本
----

  版本号：见启动日志或 sui-end-host --version
  构建信息：见启动日志

许可证
------

CivetWeb 使用 MIT 许可；游戏内容与代码的发布许可见项目仓库。
