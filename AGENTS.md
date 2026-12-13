# HomeTable 开发约定

- 2026-12-13 用户已明确验收设计并要求进入第三阶段。当前开发 Workers、D1 和 R2 本机版本，保留前端原型。正式站 hometable.frayde.com 使用独立的 wrangler.production.jsonc。
- 遵循 PRODUCT.md 与 DESIGN.md，视觉 tokens 集中于 src/index.css。
- TypeScript strict；页面、组件、类型、种子、Repository 分离。不得把模拟数据散落页面。
- 每个核心按钮必须可体验；数据通过 Repository 持久化；访客身份 UUID，昵称不是凭据。
- 演示资源位于 public/demo，正式上线前移除；不得声称为主人真实摄影。
- 变更后运行 npm run build、npm run lint、npm test 及 npm run test:app；实际检查桌面与手机。
- 不擅自调整已通过验收的视觉语言。
