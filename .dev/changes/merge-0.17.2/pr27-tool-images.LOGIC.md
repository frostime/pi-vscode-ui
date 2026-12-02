# PR #27：工具图片的逻辑原型

这份伪代码解释 [PR #27](https://github.com/frostime/pi-vscode-ui/pull/27) 原始 head `4fcbb39702f28bfd3a0a35c998c6548d166638ae` 的实际思路，不是建议的新架构，也不表示已经合入。对应的[交互 HTML 原型](pr27-tool-images.PROTOTYPE.html)可直接在浏览器打开，不需要启动 FrostPi。

目标：工具返回图片时，在该工具卡片下显示缩略图，点击放大；实时结果和重新打开的历史都支持。图片来自 Pi 返回或保存的字节，不重新读取源文件，也不重新生成截图。

## 1. 工具结果里原本就有图片

```text
read 或浏览器工具返回：
  toolCallId = "tool-1"
  content = [
    { type: "text", text: "Read image file [image/png]" },
    { type: "image", mimeType: "image/png", data: "整张 PNG 的 Base64" }
  ]
```

这不是一个图片路径或下载地址。`data` 已经包含图片本体。Pi 为模型取得图片和 FrostPi 是否显示图片，是两件事。

## 2. 后台把图片放进工具展示数据

以下省略错误文案、时间戳等与当前问题无关的字段，保留实际数据流和限制：

```text
ON 工具的实时部分结果、最终结果，或恢复一条历史工具结果
  content ← 工具结果中的 content
  output, images ← extractToolOutput(content, 每结果图片上限, 单图大小上限)

  工具展示记录.output ← output
  工具展示记录.images ← images

  随对话快照或增量，把工具展示记录发送给界面
END

FUNCTION extractToolOutput(content, maxImages, maxImageBytes)
  text ← []
  images ← []
  imageCount ← 0

  FOR EACH part IN content
    IF part 是文字 THEN
      text.APPEND(part.text)
    ELSE IF part 是图片 THEN
      imageCount ← imageCount + 1
      IF 超过本结果图片数量上限
         OR 不是支持的 PNG / JPEG / GIF / WebP
         OR Base64 格式无效
         OR 图片字节数超过单图上限 THEN
        SKIP 本张图片
      ELSE
        images.APPEND({
          id: 工具调用 ID + 图片序号,
          name: 图片名称或默认名称,
          dataUrl: "data:" + mimeType + ";base64," + part.data,
          size: 图片字节数
        })
      END IF
    END IF
  END FOR

  IF 有图片被跳过 THEN
    text.APPEND("N 张图片无法显示")
  END IF
  RETURN 截断到文字长度上限的 text, images
END
```

关键操作是拼接 `dataUrl`：它把**完整原图 Base64**放进可序列化的工具数据，没有生成更小的缩略图文件。这个 PR 限制单图和单个工具结果，但没有整份对话的图片总预算。

## 3. 图片数据先到，用户之后才展开或点击

```text
界面收到工具展示记录：
  tool = {
    output: "Read image file [image/png]",
    images: [{ dataUrl: "data:image/png;base64,整张图片…" }]
  }

  保存 tool 到当前对话的界面状态
  // 此时完整图片字符串已经传输到前端并占用内存。
  // 用户还不需要展开工具明细，也不需要点击图片。
```

“对话视图”在这里指这份发给界面的数据，不等于屏幕上已展开的内容。

## 4. 渲染时，把图片放在折叠区域外

```text
RENDER ToolActivity(tool)
  渲染工具标题和展开/折叠按钮

  IF tool 是已绑定工具 AND tool.images 不为空 THEN
    FOR EACH image IN tool.images
      渲染按钮：
        <img src=image.dataUrl>
        CSS 显示尺寸 = 112 × 78 px
        点击时打开大图
    END FOR
  END IF

  IF 工具明细已展开 THEN
    渲染参数、文字输出、diff 等明细
  END IF
END
```

缩略图与文字明细是两块独立区域。**把原图用 CSS 显示成小尺寸，不等于只传输或只持有一张小图。** 浏览器是否保留、何时释放解码后的像素缓存由浏览器决定，不在此 PR 的折叠逻辑中。

对于轮次级折叠，PR 另加了一条例外：

```text
规划连续工具/思考步骤组时：
  IF 工具含可显示图片 THEN
    结束当前普通步骤组
    让这个工具卡片单独显示
  END IF

规划 Worked 摘要时：
  IF 工具含可显示图片 THEN
    不把它加入摘要要隐藏的记录集合
  END IF
```

因此图像工具不会随着连续步骤组或 Worked 一起消失。HTML 以“2 条普通步骤 + 2 条带图工具”演示：未合入 #27 时摘要可隐藏全部 4 条；PR #27 仅把 2 条普通步骤收入摘要。

## 5. 点击放大，不再请求图片

```text
ON 点击缩略图(image)
  打开放大图组件
  放大图.src ← image.dataUrl    // 仍是已经收到的同一个 data URL
  不调用 Host 取图
  不调用 read
  不重新截屏
END

ON 关闭放大图
  关闭预览并恢复之前的焦点
  不清除工具展示记录中的 Base64
END
```

重新打开历史会话时，后台再次从 Pi 保存的工具结果中提取文字和 Base64，重建相同的展示字段；不是打开历史时去重新读取 `report.png`。

## 直接对应你的内存问题

- **没展开工具记录：**只要这条结果已进入当前加载的对话，前端就已经拿到完整图片。
- **没点缩略图：**完整图片仍已在数据中；点击只创建放大预览。
- **折叠 Worked：**该 PR 特意让带图工具留在摘要外，不能借此减少图片传输。
- **删除或隐藏图片 DOM：**也不等于删除对话状态里的 Base64。

这不是“先传图片标识、点击时再获取原图”的按需取图方案。整份会话中多张图片的 Base64 合计可能超过 Desktop 的 32 MiB 消息上限；该风险发生在数据传输阶段，不是只把工具卡片折叠就能避免。

依据：PR head 中的 `messageAssembler.extractToolOutput`、ConversationProjection 的实时/历史调用点、`ToolActivity.svelte`、`ImageGallery.svelte`、`ImageLightbox.svelte` 和 `collapseTurnTrace.ts`。原 PR 尚未适配当前 #44 的多区段分组实现；这里说明的是其原始图片展示意图，不是已验证的最终组合实现。
