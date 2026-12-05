# Blue Room 小剧场

从 SillyTavern 的扩展菜单打开 Blue Room 内嵌书库。桌面为弹窗，手机为全屏页。阅读和 MIO 使用 Blue Room 网站，外壳和内页配色跟随酒馆。

## 安装

打开酒馆的「扩展 → 安装扩展」，粘贴 `https://github.com/AYUUKI-K/Blue-Room-Tavern`。安装后刷新酒馆，再从扩展菜单打开「Blue Room 小剧场」。

手动安装时，把整个 `Blue-Room-Tavern` 目录放在当前用户的扩展目录。默认用户的路径是 `data/default-user/extensions/Blue-Room-Tavern`。

## 登录和阅读

在小窗里点「登录」，打开 Discord 授权。完成授权后回到酒馆，账号会自动连上。如果自动返回失败，授权页和酒馆都提供备用连接码入口。

关闭小窗会保留阅读位置。退出酒馆内的会话只会退出该会话。浏览器完全禁用嵌入页存储时，重新加载酒馆需要再登录。也可以用右上角的「打开网站」在浏览器直接访问 Blue Room。

## 代码结构

- `index.js` 注册入口并管理扩展生命周期。
- `src/panel.js` 管理小窗、iframe 和主题消息。
- `src/theme.js` 读取酒馆主题色，处理半透明背景和文字对比度。
- `style.css` 只作用于插件窗口和菜单入口。
- 网站侧处理内嵌主题和 Discord 登录。Supabase Realtime 只在授权期间传递一次性授权码。兑换校验留在原页面，插件本身不处理账号凭据。

插件直接以原生模块运行，不需要安装依赖或生成打包文件。开发时可用 `npm run check` 做语法检查。
