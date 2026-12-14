---
title: AS400DBHelper-开发经验总结
date: 2026-12-14 14:27:09
---

# 用 VB.NET 给 AS400 写一个顺手的查询/改数工具：从 CRUD 到礼花特效

> 一个给 IBM i（AS400 / DB2 for i）做日常维护的小工具，从"能查能改"一路做到"能造数据、能换皮肤、会在等查询时放礼花"。
> 全部代码约 9000 行 VB.NET，单进程 WinForms，除 NPOI 之外没有别的第三方依赖。

---

## 一、起点：绿屏和手写 SQL 之间的来回切

做对日贩卖系统的人大概都熟悉这个循环：

想知道一条数据现在长什么样 → 打开 5250 绿屏 → 按 F 键翻页 → 找到行 → 抄下来 → 回到代码里改 → 再回绿屏确认。

或者用 a5m2 这类工具，但每次都要手写连接、手写 `SELECT * FROM 库.表`，改一条数据要写一条 `UPDATE`，还得自己拼 WHERE，一不小心就把整表更新了。

于是就有了这个工具：**输入库名和表名，点一下查询，直接在看得到的表格里改**。改完点"保存数据"，它按主键生成逐行的 UPDATE；想批量造测试数据，另有一个专门的画面。

![主画面](/img/as400dbhelper-01-main.png)

现在它能做的事大概是这样：

| 功能       | 说明                                        |
| -------- | ----------------------------------------- |
| 查询       | 库名 + 表名，先 COUNT 再逐行取，带精确进度和"取消查询"         |
| Limit 查询 | 只取前 N 行，用来快速看表结构 / 试条件                    |
| 取数改数     | 单元格直接编辑，改过的格子打红三角，保存时只发有变更的行              |
| 新增 / 删除  | 生成 INSERT / DELETE 语句，删除按主键定位（没有主键的表禁止删行） |
| 自定义 SQL  | 临时跑一段 SQL 看结果                             |
| 导出       | 结果集导出成 INSERT 脚本或 CSV（右键菜单）               |
| 粘贴 CSV   | 从 Excel 复制一块区域，直接粘成新增行                    |
| 列头筛选     | 网格上方一行输入框，逐列本地过滤，改过的行永远留在视图里              |
| 测试数据做成   | 解析 Excel 表定义书，按父子关系批量生成关联测试数据             |
| 皮肤 / 特效  | 春·夏·秋·冬·彩虹·礼花等配色，查询等待时有小演出                |

---

## 二、整体结构

没有分层架构，也没有 MVVM，就是一个"够用就好"的结构：

```
AS400DBHelper.vb      // 连接、查询、单条/批量执行，全部 ODBC/ADO.NET
MainForm.vb           // 主画面：查询、编辑、保存、导出、皮肤、列头图标
TestDataMakeForm.vb   // 测试数据做成：定义书解析、树、固定值、生成 SQL
SqlFixedImportForm.vb // 「从SQL追加」的多行输入对话框
SkinTheme.vb          // 配色定义 + 递归套色
FireworksOverlay.vb   // 礼花演出的分层窗口渲染器（独立线程）
FrmCustomSQL / FrmBatchInsert / FrmBatchInsertFromFile ...
```

`MainForm.vb` 一个文件 3800 多行，确实不优雅，但换来的是"改一个功能不用跳三个文件"——对一个人维护的内部工具来说，这个取舍是划算的。

---

## 三、连 AS400 的那些"非文档"细节

连接串是全部踩坑的浓缩版：

```vb
Return "Driver={IBM i Access ODBC Driver};" &
       $"SYSTEM={AS400_IP};UID={USER_ID};PWD={PASSWORD};" &
       "NAMING=0;DBQ=*LIBL;" &
       $"CCSID={CCSID};" &
       "CURSORHOLD=0;" &
       "BLOCK SIZE=131072;" &
       "STATEMENTCACHE=0;" &
       "EXT_DYN_PACKAGE=0;" &
       "CURSOR_TYPE=1;" &
       "NO_PKG_CREATION=1;" &
       "DYNAMIC_CURSOR=0;" &
       "CommandTimeout=600;ConnectionTimeout=180;" &
       "LONGNAMETABLES=1;" &
       "USEDECIMALSEPARATOR=0;CMT=0;" &
       "ROWSET_SIZE=1000"
```

几个真的会咬人的点：

**1. CCSID 选错就是一堆乱码。** 同一个工具连日文库用 `932`，连中文库要改成 `13488`。这不是"字体问题"，是驱动把字节按错误的代码页解释，`得意先` 会直接变成问号，而且**只读出来是错的，写回去也会写坏**。所以这个值我是写死在常量里、按环境编译的，没做成界面配置——配置错了没人会发现，直到数据被写坏。

**2. `NAMING=0` + `DBQ=*LIBL` 才认 `库.表` 的写法。** 默认的 SQL naming 下 `TESTLIB.TBL001` 会被当成 catalog/schema，报对象不存在。

**3. `LONGNAMETABLES=1`**：不开的话长表名会被截成 10 位，`TBL001` 之类的短名没事，长名的表直接对不上。

**4. 性能大头在游标和包。** `CURSORHOLD=0` 关掉游标保持、`BLOCK SIZE=131072` 放大缓冲、`ROWSET_SIZE=1000` 对齐预取，十万行级的表从"转圈十几秒"变成"两三秒出第一批"。

**5. NULL 和空白是两个东西。** 画面上看起来都是"空"，但 `DBNull` 和 `""` 写回数据库的结果完全不同。所以保存时对每一列都要判断：`IsDBNull` 就发 `NULL`，否则发带引号的字符串。

**6. 非法字节会炸整行。** 老系统里偶尔有 CCSID 转换失败的字节，ODBC 读出来直接抛异常，一行坏掉整表都读不出来。现在的做法是给这种行打上隐藏的 `__BAD` 标记、锁定为不可编辑不可删，其它行照常工作。

---

## 四、大表查询：先 COUNT，再逐行取，可取消

最开始的实现是 `SELECT *` 一把梭，问题有两个：不知道总共多少行（进度条只能转圈），以及大表查询期间界面像死了一样。

后来改成两段式：

```vb
'① 先统计总件数
ShowProgress(ProgressBarStyle.Marquee, "正在统计件数……")
totalCount = Await Task.Run(Function()
    Dim dtCnt As DataTable = db.QueryTable($"SELECT COUNT(*) AS CNT FROM {tableName}{whereClause}")
    ...
End Function)

'② 逐行查询，每 50 行回一次进度
ShowProgress(ProgressBarStyle.Blocks, $"正在查询 0/{totalCount} 行……")
Dim loaded As DataTable = Await Task.Run(Function() db.QueryTableProgressive(
    querySql,
    Function() _queryCancel,
    Sub(n As Integer)
        If n Mod 50 = 0 OrElse n >= totalCount Then
            Me.Invoke(Sub() SetProgress(n, Math.Max(1, totalCount), $"正在查询 {n}/{totalCount} 行……"))
        End If
    End Sub))
```

关键在于**回调里每 50 行才 Invoke 一次**。一开始每行都 Invoke，十万行就是十万次跨线程调度，UI 线程被刷到彻底卡死，查询本身也慢了一个数量级。

"取消查询"也靠这个回调实现：`_queryCancel` 是个 `Boolean` 字段，取数循环每轮检查一次，为真就中止并**保持原有数据不动**——不刷新网格，也不弹错误框。

还有一个细节：`DataGridView` 重新绑定同结构的表时会**复用旧的列对象**，用户之前拖动过的列序会残留。所以绑定后要强制按 `SELECT *` 的顺序对齐一次：

```vb
For i As Integer = 0 To masterTable.Columns.Count - 1
    Dim colName As String = masterTable.Columns(i).ColumnName
    If dgvData.Columns.Contains(colName) Then
        dgvData.Columns(colName).DisplayIndex = i
    End If
Next
```

---

## 五、网格上的几个小心思

这些功能单个都不难，但很影响手感：

- **主键打红 `*`**：查 `QSYS2` 的主键信息，列头名称后面补一个红色星号。顺带解决了"这表能不能删行"——没有主键就禁用删除，因为删不精确。
- **变更红三角**：改过的格子右上角一个小三角。
  一开始监听的是 `CellValueChanged`，结果经常"改了没标记 / 标记了又消失"。原因是这个事件触发时 `DataRow.RowState` 还没变成 `Modified`，判断不可靠。
  改成监听 `DataTable.ColumnChanged`，并且**直接比较当前值和原始值**，不依赖 `RowState`，问题消失。
- **本地筛选**：网格上方一行 TextBox，逐列输入关键词过滤。用的是 `DataView.RowFilter`，但有一个必须的补丁——**有变更的行永远留在视图里**，否则改完一行它因为不匹配筛选条件而消失，用户会以为数据丢了。
- **粘贴 CSV**：从 Excel 复制一块区域，剪贴板里是 TSV，直接粘成新增行，列数对不上就报警。
- **导出**：右键菜单里分"Insert 文件"和"CSV 文件"，前者直接生成可以跑的 INSERT 脚本，方便把数据搬到别的环境。

---

## 六、列头双图标：蓝的复制逻辑名，绿的复制项目 ID

写 SQL 的时候经常需要复制字段名，而画面上显示的是日文逻辑名（`得意先コード`），实际物理名是 `TRCD` 之类。来回切太麻烦，于是做了这么一个小东西：

**鼠标停在列头上，出现两个 16px 的圆角小图标：蓝色复制逻辑名，绿色复制项目 ID。**

![列头双复制图标](/img/as400dbhelper-02-header-copy.png)

实现上是在窗体上盖了两个 `PictureBox`，`CellPainting` 之外单独管理显隐：`MouseMove` 里 `HitTest` 判断是不是列头、列宽够不够（小于 64px 就不显示，否则挤成一团），然后用 `GraphicsPath` 画圆角矩形 + 白色纸张图形。

这里踩了一个很典型的 VB.NET 坑：

```vb
' 错误的写法：Byte - Byte 是 Byte 运算，0 - 255 直接溢出
Dim c = Color.FromArgb(CInt(a.R + (b.R - a.R) * t), ...)
```

`Color.R` 是 `Byte`，两个 `Byte` 相减在 VB 里仍然按 `Byte` 运算，`0 - 255` 立刻抛 `Arithmetic operation resulted in an overflow`。而且这个异常只在特定配色下才触发（浅色背景 + 深色悬停色），测的时候不一定撞得到。

正确写法是先落到 `Integer` 再算，并夹到 0–255：

```vb
Dim ar As Integer = CInt(a.R), ag As Integer = CInt(a.G), ab As Integer = CInt(a.B)
Dim br As Integer = CInt(b.R), bg As Integer = CInt(b.G), bb As Integer = CInt(b.B)
Return Color.FromArgb(
    ClampColor(ar + (br - ar) * t),
    ClampColor(ag + (bg - ag) * t),
    ClampColor(ab + (bb - ab) * t))
```

---

## 七、测试数据做成：把"造数据"流水线化

这是整个工具里最花时间的模块，也是最能体现"工具应该替你干脏活"的部分。

![测试数据做成画面](/img/as400dbhelper-04-testdata.png)

输入是一堆 Excel 表定义书（文件名格式固定：`テーブル定義書_表名_論理名_日期.xlsx`），用 NPOI 解析出每个项目的：项目 ID、逻辑名、类型（A / AK / K / N / P / S…）、桁数、小数位。然后：

1. **左侧列表 → 右侧树**：把要造数据的表拖到树上，树上的父子关系就是数据的外键方向，拖动即可调整。
2. **倍率**：`親表生成件数 = 3`、`親:子生成比率 = 1:5`，意思是父表造 3 行，每个父行下面带 5 行子表数据。
3. **固定值**：比如 `BSCD = 1111`、`KSCD = 0000`，所有生成的表都用这个值。
4. **从 SQL 追加**（下面单独说）。
5. 点"生成预览"看效果，点"生成SQL文"直接出 INSERT 脚本，也可以"读取条件"把整套树 + 固定值存成 JSON，下次一键还原。

值的优先级是固定的：

```
① 固定值 → ② 父表同名项目继承 → ③ DataTemp 下的 CSV 参照行 → ④ 主键连番 → ⑤ 按类型随机
```

第 ③ 条是后来加的：`exe 同目录\DataTemp\*.csv` 里放的是真实环境的样本数据，同一个项目 ID 的值优先从这里取，这样造出来的 `得意先コード` 是真实存在的客户，而不是随机字符串——**造出来的数据能过外键、能对得上画面**。

### 从 SQL 反向追加固定值

实际开发中经常是先有一条能跑的 SQL，才反推需要哪些固定条件。所以做了这个按钮：

![从SQL追加固定值](/img/as400dbhelper-06-sql-import.png)

把一段 `WHERE` / `ON` 条件粘进去，点确定后：

- `A.BSCD = '1111'` → 固定项目 `BSCD`、值 `1111`
- `A.SHORIYMD < '2026-12-31'` → 固定项目 `SHORIYMD`、值 `2026-12-31`，**运算符原样保留显示为 `<`**（早期版本一律显示成 `=`，会误导人以为条件是相等的）
- `A.BSCD = :BSCD AND B.BSCD = :BSCD` → 同一个参数绑定的两个项目，生成时**保证取同一个值**
- 树里一张表都没有时，从 SQL 的 `FROM` / `JOIN` 里把所有表名扒出来自动加进树

运算符识别这块要小心，不能简单找 `=`：

```vb
Private Function GetComparisonOperator(rest As String) As String
    If rest.Length >= 2 Then
        Select Case rest.Substring(0, 2)
            Case "<=", ">=", "<>", "!=", "^="
                Return rest.Substring(0, 2)
        End Select
    End If
    Select Case rest(0)
        Case "="c, ">"c, "<"c
            Return rest(0).ToString()
    End Select
    Return ""
End Function
```

否则 `>=` 会被切成人 `>` 加一个孤零零的 `=`，`<>` 会被当成"等于空"。

---

## 八、皮肤，和一些"不务正业"的特效

内部工具也是工具，天天看的东西，配色舒服一点心情会好一点。皮肤是一组配色对象（背景、强调色、表头、斑马纹…），切换时递归套到窗体所有控件上，选择存到 exe 同目录的 `skin_config.txt`。

![四季皮肤](/img/as400dbhelper-05-skins.png)

---

## 九、几条可以直接抄走的经验

1. **VB.NET 的 `Byte` 运算会溢出。** `Byte - Byte` 还是 `Byte`，`0-255` 直接抛异常。所有颜色插值、像素运算先转 `Integer`。
2. **WinForms 里判断"用户改了什么"，别信 `CellValueChanged` 的时序。** 监听 `DataTable.ColumnChanged`，比较当前值和 `OriginalValue`。
3. **大表查询的回调要节流。** 每行 `Invoke` 一次，UI 线程会被彻底淹掉；50 行一次就够顺滑了。
4. **`DataGridView` 重新绑定会复用列对象。** 列顺序、列宽、隐藏状态都可能残留，绑定后强制 `DisplayIndex` 对齐。
5. **子窗口的 z 顺序随时会被改。** 需要"永远在最上面"的自绘层，要么别和别的控件重叠，要么定期重新提层。
6. **动画要么别抢 UI 线程。** 需要稳定帧率就用独立线程 + 分层窗口，别指望 `Timer` 在阻塞的主线程里正常跑。
7. **测试数据要能"回放"。** 一套树 + 固定值存成 JSON，下次一键还原，比每次重新点一遍强太多。
8. **内部工具也值得一点仪式感。** 皮肤、礼花这些看似无用的东西，是这个工具被同事主动打开的原因之一。

---

## 十、后续想做的

- 把 `MainForm.vb` 里的 SQL 生成逻辑抽成单独的 `SqlBuilder`，现在散在保存 / 删除 / 测试数据三处，规则已经开始不一致了。
- 测试数据生成的"值优先级"做成可配置，而不是写死在代码里。
- 导出支持直接生成 `MERGE`，现在跨环境同步还得先删再插。

---

*工具本身是内部用的，代码里带着真实库名和连接信息，所以没有开源。上面这些坑和做法，希望能给同样在跟 AS400 打交道的人省点时间。*
