import { recommended } from "./index.mjs";

// 可独立使用的配置，只运行 UI 审计。已有配置的项目可以只导入 recommended。
export default {
  plugins: [],
  categories: { correctness: "off" },
  jsPlugins: ["./index.mjs"],
  rules: recommended,
};
