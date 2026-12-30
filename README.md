# unslop-audit

这个脚本是 **SKILL 第 2 步 Audit 的粗粒度预筛器 / CI 门禁**

以下内容靠静态文本扫描做不到，仍需要人或上层流程：

- Step 1 渲染截图判断、Step 3 heavy/light/no slop 的程度判断、Step 4 的 Direction 五行
  （Product / Character / World / Moments / Signature）与"停下来等用户确认方向"
- Step 5–8 的九 pass **顺序修复语义**、渲染复查、报告、story video
- Checklist 的语义项：one bright element / quiet chrome / clear idea、accent 4.5:1 对比度、
  nested radius 计算、table row states、hero 整体构图、chart hierarchy、focus ring、
  signature detail、template check
- 分数（10/5/2/1 × 3）是脚本自定义权重，SKILL 本身没有"分数"概念

## 在 Oxlint 中检查 JSX / TSX

[Oxlint 插件](oxlint/README.md)提供 49 条可单独配置的规则，直接在 JSX 使用位置报告问题。
独立 HTML、CSS 文件以及带评分的报告仍由 Python 脚本处理。

在仓库根目录运行以下命令即可查看示例诊断。样例故意包含违规项，预期退出码为 1。

```sh
npx --yes oxlint@1.100.0 -c oxlint/recommended.mjs tests/unittests
```
