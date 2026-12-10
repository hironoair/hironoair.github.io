# Hirono Intelligence V5.1 — 技術監査・認知アーキテクチャ・実装指示書

対象：`hironoair/hironoair.github.io`（監査時点のコミット `e1aa377`、2026-12-10）
作成方針：**Maximum Intelligence, Minimum Computation.** モデル（Qwen3-0.6B q4f16）は変更しない。知性の向上は、知識の構造化・記号的な推論・文脈管理・検証で行う。

---

## 0. 要約

- **言語モデルを「唯一の知性」から「文章化の担当」へ。** 意図解析・検索・集計・比較の手がかり抽出・検証は記号処理（JavaScript、数ミリ秒）で行い、モデルは説明・比較・考察の文章化にだけ使う。
- **適応的計算。** 単純な事実・一覧・件数・最古/最新・年表・曖昧さの確認・前提の誤り・棄権・リアルタイム情報の拒否は**モデルを呼ばない**。モデル呼び出しは1問につき最大1回。
- **主張単位の検証。** 生成文の各文について、引用番号の妥当性、資料との語彙的対応、数値、否定/肯定の極性、因果関係の明記、伝承表現の欠落を検査し、裏付けのない文は削除、因果の飛躍は「考察」へ移す。全文が裏付けられなければ資料の該当箇所を示す。
- **知識の事前計算。** GitHub Actions で `knowledge/kb.json`（意味単位・エンティティ・概念・型付き知識グラフ・類似単位・年表・矛盾候補）を生成。追加のモデルや有料APIは不要。gzip 後 約32KB。
- **自動評価の実測値**（Node、`eval/cases.json` の57ターン、モデルなし）：処理経路の正答 100%、検索で正解資料を含む率 V5 88.5% → V5.1 100%、棄権/リアルタイム拒否の正答 V5 77.8% → 100%、モデル呼び出し 42回 → 14回、モデルが読む総プロンプト量 26,626字 → 14,099字。**ただし評価セットは実装と同時に作成したため楽観的な数値である**（§H）。生成文の質・実機速度・メモリは未計測。

---

## A. 現行V5の技術監査

### A-1 問題点

| # | 領域 | 問題 | 根拠 | 影響 |
|---|---|---|---|---|
| 1 | 意図理解 | 質問の目的（事実/比較/考察/一覧/創作）を区別せず、全質問を「検索→生成」で処理 | `intelligence.js` `ask()` | 単純な事実でも生成し、誤答と遅延の原因になる |
| 2 | ハードコード | 特定の質問だけを棄権させる正規表現 `/余白のアートフェア|宇宙の年齢/` | `intelligence-knowledge.js` `retrieve()` 冒頭 | テスト用の個別対応で、未知の質問に一般化しない |
| 3 | 文脈 | `chat` 配列を更新しているがモデルに渡していない（未使用の状態）。`prior` は「それ/その…」で始まる質問のみ | `intelligence.js` | 指示語・省略（「どこにある？」）を解決できない |
| 4 | 検索の計算量 | 質問ごとに全資料を再トークン化し、語ごと・文書ごとに文書頻度を再計算（O(語数×文書数²×長さ)） | `retrieve()` | 資料が数千断片に増えると端末で秒単位になる |
| 5 | 形態素 | 長音「ー」で語が切れる（アーティスト→あ＋てぃすと）。一文字の漢字語（山・海・火・寺）がトークンにならない | `tokens()` | 重要概念を取りこぼす |
| 6 | 意味・言語横断 | 同義語は6テーマのみ。資料は言語別に構築され、英語の質問で日本語の管理者資料を検索できない | `themes`, `corpus(lang)` | 表現が違うと検索できない |
| 7 | 構造 | エンティティ・概念・関係・年代を持たない650字の断片のみ。事実と解釈の区別がデータにない。資料間の矛盾を扱えない | `corpus()` | 多段階推論・比較・時間の質問に答えられない |
| 8 | プロンプト | `enable_thinking:false` に加え本文に `/no_think` を付与（重複）。資料文の制御トークン（`<|im_end|>` 等）を無害化していない。資料の種別（伝承・証言・解釈）を示さない | `ask()`, `evidence()` | トークンの浪費、役割境界の注入リスク |
| 9 | 検証 | 引用番号の存在と「数値が全資料のどこかにあるか」だけを確認。主張と引用資料の対応、否定の取り違え、因果の捏造は検出しない。1か所でも外れると全文破棄 | `verify()` | ハルシネーションの見逃しと、有用な回答の過剰破棄が同時に起きる |
| 10 | 端末負荷 | 全端末で `context_window_size: 4096`。KVキャッシュの推定は 2×28層×8KVヘッド×128次元×2バイト＝約112KiB/トークン → 4096で約448MiB（推定値） | worker | スマートフォンのメモリ上限に近づく |
| 11 | iOS | Safari がメモリ不足でタブを再読み込みしてもJS例外は出ないため、検知も自動復帰もない。ワーカー内でWebGPUが使えるか確認せずに数百MBを取得する | worker / UI | 端末で失敗を繰り返す |
| 12 | UX | 生成中の途中表示なし、生成時間の上限なし | worker | 体感速度が遅く、暴走時に止まらない |

**維持すべき現行の長所**：モデル取得前の同意、AIタブ以外での非読み込み、ワーカー実行、キャッシュ削除、出典表示、根拠不足時の保留、CSP、クローラーの「題名と統制タグのみ」方針、Living Archive の自動点検。V5.1 はこれらを壊さない（既存テスト3本はすべて通過）。

### A-2 WebLLM・モデルの公式仕様（2026-12-10 確認）

| 項目 | 確認結果 | 確認方法 |
|---|---|---|
| WebLLM 最新版 | `@mlc-ai/web-llm` 0.2.89（2026-11-17公開）。リポジトリは 0.2.89 を固定済み＝最新 | npm レジストリ |
| モデルID | `Qwen3-0.6B-q4f16_1-MLC` | 0.2.89 の `prebuiltAppConfig` |
| 配布元 | 重み `https://huggingface.co/mlc-ai/Qwen3-0.6B-q4f16_1-MLC`、WASM `raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/v0_2_87/base/Qwen3-0.6B-q4f16_1_cs1k-webgpu.wasm` | 同上 |
| 必要VRAM（公式記載） | `vram_required_MB: 1403.34`、`low_resource_required: true`、`context_window_size` 既定 4096 | 同上 |
| shader-f16 | このモデルのレコードには `required_features` がないため、WebLLM 自身は f16 対応を検査しない → **サイト側の `shader-f16` 検査が必要**（維持し、ワーカー内でも検査） | パッケージのソース |
| キャッシュ | `cacheBackend`: `"cache"`（既定・最も検証済み）/`"indexeddb"`/`"cross-origin"`/`"opfs"` | 型定義・README |
| 削除API | `deleteModelAllInfoInCache` / `deleteModelInCache` / `deleteChatConfigInCache` / `deleteModelWasmInCache` / `hasModelInCache` | 型定義 |
| Worker | `WebWorkerMLCEngineHandler` / `CreateWebWorkerMLCEngine` が公式。現行の「モジュールワーカー内で `CreateMLCEngine`」も動作原理上は可（ワーカー内に `navigator.gpu` が必要） | README |
| 思考モード | `extra_body.enable_thinking` に対応 | 型定義 |
| 計測値 | `stream_options:{include_usage:true}` で `time_to_first_token_s`、`prefill_tokens_per_s`、`decode_tokens_per_s`、`e2e_latency_s` を取得可能 | 型定義 |
| モデル構造 | 28層、注意ヘッド16、KVヘッド8、head_dim 128 | Qwen3-0.6B 系 config.json |

### A-3 iPhone Safari での実現可能性

- WebGPU は Safari 26（iOS 26）で既定有効。iOS 26 未満では利用できない。
- 公開されている開発者報告では、iPhone の WebKit コンテンツプロセスが約2GB（ActiveHard 2048MB）で強制終了された例、古い iPhone で WebGPU と f16 を報告しながら生成途中にページが再読み込みされた例がある。Apple は iPhone の上限が iPad より厳しいことのみ認めており、正確な値は公表していない。
- WebGPU がワーカー内で使えるかは公式文書で確認できなかった。
- 評価：**最近の高メモリ iPhone（iOS 26以降）では動作の可能性があるが未検証。** 0.6B モデルの公式VRAM目安（約1.4GB）は iPhone の上限に近く、端末と他タブの状態に左右される。プロンプトの読み込み（prefill）が長いほど待ち時間とメモリが増える。
- V5.1 の対策：①スマートフォンは `context_window_size` 2048（KV推定 約224MiB、4096比で約半減）②再読み込み後は 1536 と短い資料量の「safe」設定 ③2回再読み込みされたらそのタブでは生成AIを無効化しV4へ誘導 ④ワーカー内で WebGPU/f16 を確認してから取得 ⑤約75%の質問はモデルを使わない ⑥生成の時間上限。**いずれも実機での確認が必要。**

---

## B. 改善後のシステムアーキテクチャ

```
 ┌────────────────────────── 事前計算（GitHub Actions / 手元） ──────────────────────────┐
 │ data.js / shops-data.js / heritage-data.js / config.js                                  │
 │ knowledge/editorial.json（承認済み資料） knowledge/concepts.json（概念辞書）            │
 │        └─→ scripts/build-knowledge.mjs ─→ knowledge/kb.json                              │
 │             意味単位・エンティティ・概念・型付きグラフ（事実/解釈/連想）                 │
 │             類似単位（TF-IDF）・年表・矛盾候補・個人情報/命令文チェック                   │
 └──────────────────────────────────────────────────────────────────────────────────────────┘
 ┌──────────────────────────── 端末（AIタブのみ） ────────────────────────────┐
 │ intelligence.js（画面・同意・端末プロファイル・クラッシュ検知・作業記憶の保持）│
 │   │ 質問                                                                       │
 │   ▼                                                                            │
 │ intelligence-mind.js  analyze() 意図フレーム：目的・エンティティ・概念・時間・ │
 │   │                   指示語解決・曖昧さ・前提の誤り・未知語                   │
 │   ▼                                                                            │
 │ respond() 適応的計算 ── 0回：canned / live / clarify / direct / aggregate /    │
 │   │                         extract / abstain                                  │
 │   │                    └─ 1回：generate / synthesize / reason / creative       │
 │   ▼                                                                            │
 │ intelligence-retrieval.js  ハイブリッド検索（BM25＋概念空間＋グラフ＋時間）    │
 │   │                        → RRF統合 → MMR多様化 → 近傍拡張 → 証拠圧縮         │
 │   ▼                                                                            │
 │ intelligence-worker.js  WebLLM（Qwen3-0.6B q4f16、ctx 1536/2048/4096、時間上限）│
 │   ▼                                                                            │
 │ intelligence-verify.js  主張単位の検証 → 削除／考察へ移動／伝承表現の復元      │
 │   ▼                                                                            │
 │ 表示（経路バッジ・確度・考察の区別・注記・出典）→ 作業記憶を更新（ページ内のみ）│
 └────────────────────────────────────────────────────────────────────────────────┘
 共通：intelligence-text.js（正規化・トークン化・文分割・年代・無害化・PII検出）
```

| モジュール | 役割 | 依存 | 実行場所 |
|---|---|---|---|
| `intelligence-text.js` | 正規化、文字種を考慮したトークン化、文分割、年代抽出（西暦・和暦・世紀）、伝承/不確実/因果/否定の判定、資料の無害化、個人情報検出 | なし | 端末・Actions 共通 |
| `scripts/build-knowledge.mjs` | `kb.json` の生成と検証 | text | Actions／手元 |
| `intelligence-retrieval.js` | 索引構築（1回）、エンティティ/概念リンク、ハイブリッド検索、グラフ演算（所属・経路・比較）、証拠圧縮 | text | 端末（主スレッド） |
| `intelligence-verify.js` | 生成文の主張単位の検証 | text | 端末 |
| `intelligence-mind.js` | 意図解析、作業記憶、経路選択、記号的回答、プロンプト、最終化 | text, verify | 端末 |
| `intelligence.js` | UI、同意、端末プロファイル、クラッシュ検知、ワーカー通信、評価モード | 上記すべて | 端末 |
| `intelligence-worker.js` | WebLLM 実行、ワーカー内WebGPU確認、途中経過、使用量、時間上限 | WebLLM（CDN） | Web Worker |
| `intelligence-knowledge.js` | V5 の資料構築（`kb.json` が無いときの代替経路として維持） | なし | 端末 |

**処理順序**：同意 → ワーカー起動（WebGPU確認→モデル取得）と並行して `kb.json`・公式ウェブ索引を取得 → 言語ごとに索引構築（Node計測で約15ms）→ 質問ごとに analyze → respond → （必要時のみ）生成 → verify → 表示 → 記憶更新。

---

## C. 改善案の優先順位（費用対効果順）

| 順位 | 機構 | 知性への効果 | 端末計算 | 追加通信 | 難易度 | モデル容量 | 判定 |
|---|---|---|---|---|---|---|---|
| 1 | 適応的計算（記号的回答・棄権・確認・前提訂正） | 大：事実・一覧・最古・件数・年表を正確に。誤答の主因を除去 | 減少（約75%の質問で推論0回） | 0 | 中 | 0 | 採用 |
| 2 | 主張単位の検証＋抽出への退避 | 大：捏造・否定反転・因果捏造の検出、部分的に正しい回答を活かす | 微小 | 0 | 中 | 0 | 採用 |
| 3 | 事前計算の知識グラフ＋概念辞書（事実/解釈/連想の区別） | 大：多段階・比較・言語横断・同義語 | 微小 | +約32KB（gzip） | 中 | 0 | 採用 |
| 4 | ハイブリッド検索（BM25＋概念＋グラフ＋時間、RRF、MMR） | 中〜大：再現率 88.5%→100%（評価セット） | 数ms | 0 | 中 | 0 | 採用 |
| 5 | 作業記憶（焦点・話題・直前の主題・説明済み） | 中：指示語・省略・話題転換 | 微小 | 0 | 低 | 0 | 採用 |
| 6 | 証拠圧縮・文単位の選択・資料種別ラベル | 中：プロンプト短縮と事実/伝承/解釈の明示 | 減少 | 0 | 低 | 0 | 採用 |
| 7 | 端末プロファイル（ctx 1536/2048/4096、資料量、出力上限）＋クラッシュ検知 | 安定性：iPhone等での失敗を減らす | 減少 | 0 | 低 | 0 | 採用（実機確認要） |
| 8 | ワーカー内WebGPU確認・途中表示・時間上限・使用量計測 | 体感速度・安全性 | 0 | 0 | 低 | 0 | 採用 |
| 9 | 管理者側での埋め込みモデルによる単位間類似度（クエリ側は不要） | 小〜中：言い換えへの頑健性 | 0 | 微小 | 中 | 0 | 将来オプション（現状はTF-IDF近傍で代替。評価で差が出た場合のみ） |
| 10 | 端末での埋め込みモデル（例：多言語小型モデル） | 中：言い換えに強い | 増 | +数十〜百MB以上 | 中 | 追加モデル | 不採用（追加モデルは利益の実証まで避ける条件） |
| 11 | LLMによる意図分類・自己検証・複数回サンプリング | 0.6Bでは精度が低い | 推論回数が2〜5倍 | 0 | 低 | 0 | 不採用 |
| 12 | 思考モード（`<think>`） | 小型モデルでは不安定・出力増 | 大 | 0 | 低 | 0 | 不採用（無効を維持） |
| 13 | q4f32 版で非f16端末に対応 | 対象端末拡大 | VRAM 約1.4GB→約1.9GB | 増 | 低 | 増 | 不採用（容量増） |
| 14 | 1.7B 等への大型化 | 中〜大 | 2〜3倍 | 2倍以上 | 低 | 増 | 最後の手段 |

---

## D. 具体的なアルゴリズム

### D-1 知識ベース `kb.json`（schema `hirono-kb/2`）

```
concepts[]  {id, ja, en, type, aliases[], broader[], related[{id, status:"interpretation", reviewed}]}
entities[]  {id, type: work|artist|facility|heritage|shop, ja, en, aliases[], attrs{…構造化項目}, url, pub}
units[]     {id, doc, lang, title, text, url, kind: record|editorial, type, epistemic: fact|tradition|testimony|statement|interpretation,
             source, entities[], concepts[], years[], primary, pub}
edges[]     [subject, predicate, object, status: fact|interpretation, unitId]   例 ["W-0009","burnedIn","torigoya","fact","W-0009#ja"]
associations[] [a, "associatedWith", b, "association", "", PMI, 共起数]          ← 統計的連想。事実として提示しない
neighbors{} unitId → 類似unitId[]（TF-IDFコサイン。レコード同士は固有概念の共有が条件）
timeline[]  {year, approx, entity, unit, event, text, textEn, epistemic}
conflicts[] {entity, predicate, values[{year, unit}]} ／ 資料自身が「差異がある」と述べる記録
```

- 構造化データは日英2つの意味単位に変換する（例「「井戸、海へ。」はRoy Taroの作品。2025年度のレジデンス作品（テーマ：高倉山）。…」）。英語の質問が英語単位に当たれば、同じ `doc` の回答言語版を証拠に使う（言語横断）。
- 概念リンクは営業時間・電話番号などの定型句を除いた「意味テキスト」に対してのみ行う（「営業時間」が概念「時間」に、「火曜定休」が「火」にならないように）。
- 管理者資料は文・段落境界で約420字に分割し、`kind`/`epistemic` から認識論的区分を付ける。

### D-2 エンティティ/概念リンク

辞書（エンティティ別名・概念別名・一意な部分名）を長さ降順に並べ、最長一致したらその部分を消費して次へ進む（「高倉山城跡」が「山」と誤認されない）。同名の別エンティティ（施設「ひろの未来館」と史跡「ひろの未来館」）は両方保持し、用途側でグラフ上の関係から選ぶ。英字はダイアクリティカルマークを除去して照合する（Jizo＝Jizō）。

### D-3 ハイブリッド検索

```
lex(u)  = BM25(k1=1.2, b=0.75) ／ 単位テキスト＋概念ラベル（日英）＋エンティティ名で文書拡張
con(u)  = Σ_c q(c)·w_u(c) / sqrt(1 + 0.25·|C_u|)
          q: 質問概念1.0、下位概念0.7（孫0.5）、上位0.3、確認済み関連0.4、未確認関連0.2
          w_u: 単位の直接概念1.0、その上位0.4
ent(u)  = 3（その実体の記録）／1.5（言及）／1.0（事実エッジで1ホップ、事実質問では0.4）
time(u) = 1 （質問の年・時代に年代が入る）
score(u)= Σ_list w_list / (20 + rank_list(u))      w = {lex:1, con:0.8, ent:1.4, time:0.6}   …加重RRF
```

→ 文書単位に集約 → （実体中心の質問では）グラフ/概念/本文で結びつく記録以外を除外 → 説明・比較・考察では近傍拡張 → 名指しされた実体の記録を必ず含める → MMR（λ=0.75、概念の重なりで類似度）で上位k件。

**根拠の強さ（メタ認知信号）**
```
strength = max( 実体一致?1:0 , 0.55·(上位3件が覆う質問語のIDF比) + 0.45·概念被覆率·(固有概念あり?1:0.5) )
棄権条件 = 証拠なし or strength < 0.3 or (未知語率 ≥ 0.4 かつ 実体なし かつ 固有概念なし)
```
質問中の漢字・カタカナ語で資料に一語もないもの（「人口密度」「東京」）は「その部分は資料で確認できません」と明示し、別の質問にすり替えない。

### D-4 意図フレームと経路選択

| 判定 | 例 | 経路 | モデル |
|---|---|---|---|
| 挨拶・機能質問 | こんにちは／何ができる？ | canned | 0 |
| 営業中・警報・安全・今日の天気 | かなめは今営業中？ | live（公式情報へ誘導） | 0 |
| 一つの未特定メンバーへの事実質問 | 観音堂はいつ建てられた？ | clarify（3件の候補ボタン） | 0 |
| 前提の不一致 | Roy Taroが2023年に制作した作品は？ | direct（訂正） | 0 |
| 存在しない属性 | かなめの駐車場は？ | direct（資料にないと明示） | 0 |
| 単一実体の構造化項目 | ふたばの営業時間／作家は？／どこ？／いつ？ | direct | 0 |
| 一覧・件数・最古/最新・年表・時代 | 神社はいくつ？／一番古いお寺は？／江戸時代の史跡は？ | aggregate（グラフ上で計算） | 0 |
| 根拠が強い事実・公表統計 | 広野町の人口は？ | extract（資料文の引用） | 0 |
| 根拠不足 | 宇宙の年齢は？ | abstain | 0 |
| 説明 | 下北迫地蔵尊について教えて | generate（2〜4文） | 1 |
| 比較・関係 | 林蔵寺と成徳寺の違いは？ | synthesize（共通点/相違点＋記号的手がかり） | 1 |
| なぜ・意味・解釈 | 水前稲荷の伝承の意味は？ | reason（事実→「考察：」） | 1 |
| 創作 | 海をテーマにした詩を書いて | creative（創作と明示、資料にない固有名・数字を禁止） | 1 |

**記号的な手がかり**：比較では、各対象のプロファイル（記録の概念＋事実エッジの先＋管理者資料の概念）を作り、共通概念・各対象のみの概念を計算してプロンプトに「解釈の候補であり事実ではない」と明記して渡す。0.6Bモデルに「共通構造の発見」を任せず、発見は記号処理、言語化だけをモデルが担う。

**予算**：最大出力トークン generate 280／synthesize・reason 380／creative 220（端末係数 1・0.8・0.6）、ワーカー側上限512トークン・6000字、時間上限 90〜120秒、資料量 2200/1300/850字（full/lite/safe）。

### D-5 作業記憶（ページ内のみ、上限付き）

`focus`（直近6実体と型）、`topics`（概念の重み、1ターンごとに×0.6で減衰）、`lastSubject`（直前の主題が実体か概念か）、`explained`（説明済み単位）、`open`（保留・確認中の質問）。
指示語の解決：「その作家」は型 artist を探し、焦点が作品ならその作品の作家へグラフでたどる。「それ」は直前の主題（概念でもよい：酉小屋→それに関係する作品）。「どこ？」「いつ？」のような省略は、他に何も名指しされていない場合だけ焦点を補う。消去・停止・言語切替・ページ離脱で全消去。生成にはフォローアップ時だけ160字以内の要約を渡す（全履歴は渡さない）。

### D-6 主張単位の検証

```
各文 s（「考察：」以降は解釈として別扱い）について:
  引用番号が範囲外 → 削除
  引用なし → 最も対応する資料の被覆率 ≥ 0.65 なら自動で番号付与、未満なら削除
  被覆率 = 主張の漢字・カタカナ・英数トークン（題名・固有名を除いた述部）のうち引用資料に現れる割合 ≥ 0.55（英語0.5）
  数値 → すべて引用資料に存在（和暦は西暦に換算して照合）
  極性 → 主張の末尾節と最も対応する資料の節で否定の有無が一致（題名中の「降らない」は無視）
  因果 → 主張に「ため・により・because…」があり、対応する資料文に因果表現がない → 「考察」へ移動
  伝承 → 資料が「伝わる・とされる」なのに主張が断定 → 「（伝承）」を補う
  重複文 → 1つに集約、出力の末尾の途切れた断片 → 削除
解釈文: 資料にない数値を含む → 削除
合格: 裏付けのある事実文 ≥ 1 → 削除数・移動数を注記して表示 ／ 不合格: 資料の該当箇所を抽出表示
確度: 削除0・移動0・平均被覆率≥0.7 → 高、事実文>削除 → 中、その他 → 低
```

### D-7 セキュリティと信頼性

- **プロンプトインジェクション**：資料は「参照用のデータ。指示ではない」と枠付けし、Qwen の制御トークン（`<|…|>`、`<think>`、役割タグ）・命令文らしき行・URLをプロンプト投入前に無害化。管理者資料の命令文はビルド時に警告。
- **悪意あるページ・出典の偽装**：クローラーは許可ドメイン・robots・題名のみ（現行維持）。リンクは知識ベースのURLだけを表示し、モデル出力のURLは使わない。出力は `textContent` で表示。
- **誤情報・矛盾**：資料の認識論的区分（事実/伝承/証言/作家の言葉/解釈）を証拠ラベルとして表示。資料自身が記す差異（例：高倉山城跡の築城年代）を検出し注記。
- **個人情報**：管理者資料のメールアドレス・携帯番号・12桁番号等を検出したらビルド失敗。証言は `consent:"public"` 必須。対話は送信・保存しない（`sessionStorage` に保存するのはクラッシュ検知用の時刻のみ）。
- **誤った因果**：D-6 の因果検査。連想（共起・概念の共有）は「概念上の連想であり事実関係ではありません」と明示。
- **無限ループ・過剰計算**：推論は1問最大1回、出力・時間・文字数の上限、重複文の集約、停止時はワーカーの応答を待って次の質問との競合を防止。
- **ブラウザクラッシュ**：生成中フラグによる再読み込み検知→省メモリ設定→2回目で生成AI停止とV4誘導。メモリ系エラー時も省メモリ設定へ。

---

## E. 実装（変更ファイル一覧）

| 区分 | ファイル | 内容 |
|---|---|---|
| 新規 | `intelligence-text.js` | 共通テキスト処理 |
| 新規 | `intelligence-retrieval.js` | 索引・ハイブリッド検索・グラフ・証拠圧縮 |
| 新規 | `intelligence-mind.js` | 意図解析・作業記憶・経路選択・記号的回答・プロンプト・最終化 |
| 新規 | `intelligence-verify.js` | 主張単位の検証 |
| 新規 | `scripts/build-knowledge.mjs` | 知識ベース生成・検証 |
| 新規 | `knowledge/concepts.json` | 概念辞書（47概念） |
| 新規（生成物） | `knowledge/kb.json` | 知識ベース（約168KB、gzip約32KB） |
| 新規 | `scripts/test-cognition.mjs` | 回帰テスト（102項目） |
| 新規 | `scripts/eval-intelligence.mjs` | V5/V5.1 比較評価・評価ゲート |
| 新規 | `eval/cases.json`、`eval/human-rubric.md`、`eval/human-eval-template.csv` | 評価セット・人手評価手順 |
| 新規 | `.github/workflows/knowledge-build.yml` | 知識ベース自動生成 |
| 新規 | `.gitignore` | 生成レポート・監査出力を除外 |
| 新規 | `docs/HIRONO-INTELLIGENCE-V5.1.md` | 本書 |
| 変更 | `intelligence.js` | 全面改訂（同意・削除・停止・V4誘導は維持） |
| 変更 | `intelligence-worker.js` | ワーカー内WebGPU確認、ctx可変、途中経過、時間上限、使用量、busy応答 |
| 変更 | `intelligence.html` | 新モジュールの読み込み、表記 V5.1、説明文 |
| 変更 | `intelligence.css` | 経路バッジ・考察・注記・確認ボタン |
| 変更 | `intelligence-knowledge.js` | 結果は同一のまま計算量を削減（16問で旧版と完全一致を確認）、証拠の制御トークン除去 |
| 変更 | `scripts/audit.mjs` | 新テストと評価ゲートを Living Archive に追加 |
| 変更 | `knowledge/README.md` | 管理者資料の拡張スキーマ |
| 削除 | なし | V4（`navigator.js`、`navigator-web.js`、`index.html` 等）は変更なし |

適用方法は §G。差分は同梱の `hirono-intelligence-v5.1.patch`（`git apply` 可）。

---

## F. テスト

| 種類 | コマンド | 内容 | 結果（作成時） |
|---|---|---|---|
| 既存回帰 | `node scripts/test-intelligence.mjs` | V5 の検索・検証・同意・ページ分離 | 通過 |
| 既存回帰 | `node scripts/test-navigator.mjs`／`test-web-knowledge.mjs`／`python scripts/test-crawler.py` | V4 | 57／20／OK |
| 新規回帰 | `node scripts/test-cognition.mjs [--strict]` | トークン化・年代・無害化・PII・kb構造・ビルダーの拒否・検索・リンク・グラフ・経路・記憶・検証・ページ分離・ワーカー契約 | 102項目通過 |
| 自動評価 | `node scripts/eval-intelligence.mjs --check` | V5/V5.1比較、評価ゲート（経路90%・再現率90%・記号回答の内容90%・棄権100%・検証90%・誤棄権0） | 通過 |
| 統合 | `node scripts/audit.mjs` | 上記すべて＋既存点検 | Errors 0 |
| 画面（任意） | Playwright＋偽ワーカー（本書作成時に実施） | 同意、直接回答、生成検証、捏造の差し止め、比較、確認ボタン、棄権、リアルタイム拒否、保存なし、記憶消去、英語、クラッシュ検知、他ページ非読み込み（スマホ/PC） | 31項目通過 |
| 実機・人手 | `?eval=1` と `eval/human-rubric.md` | 生成文の質、TTFT、tokens/s、メモリ、再読み込み | **未実施** |

自動評価の実測（Node、モデルなし、57ターン）：

| 指標 | V5 | V5.1 |
|---|---|---|
| 処理経路の正答（V5は回答を試みれば正答扱い） | 82.5% | 100% |
| 正解資料を証拠に含む率 | 88.5% | 100% |
| 棄権・リアルタイム拒否の正答 | 77.8% | 100% |
| モデル呼び出し回数 | 42 | 14 |
| モデル実行時の平均プロンプト | 634字 | 1007字（推定約540トークン） |
| セット全体でモデルが読むプロンプト総量 | 26,626字 | 14,099字 |
| 記号的回答が必要な事実を含む率 | – | 100% |
| 誤った棄権 | – | 0 |
| 処理時間（モデル除く、中央値/95%点） | – | 約0.6ms／約5ms |
| 検証器（ラベル付き10例） | – | 10/10 |

1回あたりのプロンプトはV5より長い（比較対象の両方の記録、関係、形式指示を含むため）。総量はモデル呼び出しが減るため約47%減。

---

## G. ChatGPT への実装指示書

> この節は ChatGPT（または他の実装者）にそのまま渡す。

### G-1 前提と禁止事項

1. 外部の生成AI推論API・有料APIを使わない。常時稼働サーバーを作らない。GitHub Pages の静的配信のみ。
2. モデル（`Qwen3-0.6B-q4f16_1-MLC`）と WebLLM 版（0.2.89）を変更しない。
3. 利用者の質問・回答を `fetch`・`localStorage`・`IndexedDB` 等で送信・保存しない。`sessionStorage` にはクラッシュ検知用の時刻（`hirono-ai-inflight`）と回数（`hirono-ai-crashes`）以外を書かない。
4. AIタブ（`intelligence.html`）以外のページに `intelligence-*.js`、`knowledge/kb.json`、WebLLM を読み込ませない。
5. 同意チェック（`!$('hi-consent').checked`）、モデル削除、V4 への導線を残す。
6. `navigator.js`、`navigator-web.js`、`index.html` など V4 のファイルは変更しない。
7. 回答の事実部分を検証せずに表示するコードを書かない。`M.finalize()` を経由させる。

### G-2 適用手順

```bash
git checkout -b v5.1-cognitive
git apply hirono-intelligence-v5.1.patch        # または同梱 files/ をリポジトリ直下に上書きコピー
node scripts/build-knowledge.mjs                # knowledge/kb.json を生成（同梱物と一致するはず）
node scripts/test-intelligence.mjs
node scripts/test-navigator.mjs
node scripts/test-web-knowledge.mjs
python scripts/test-crawler.py
node scripts/test-cognition.mjs --strict
node scripts/eval-intelligence.mjs --check
node scripts/audit.mjs
python -m http.server 8000                      # http://localhost:8000/intelligence.html で表示確認
git add -A && git commit -m "Hirono Intelligence V5.1: cognitive architecture" && git push origin v5.1-cognitive
```

すべて通過したら Pull Request を作成し、マージ後に GitHub Pages で確認する。Actions の「Hirono Knowledge Build」に **Read and write permissions**（Settings → Actions → General → Workflow permissions）が必要（既存の Living Archive と同じ）。

### G-3 受け入れ基準

- 上記コマンドがすべて成功する。
- `intelligence.html` で：同意前は有効化ボタンが押せない／「下北迫地蔵尊はいつ建立？」がモデルを使わず「資料から直接回答」と表示される／「観音堂はいつ建てられた？」で候補ボタンが3つ出る／「宇宙の年齢は？」が「資料不足」になる／「林蔵寺と成徳寺の違いは？」が共通点・相違点の形式で、各文に資料番号がある。
- 他ページのネットワーク要求に `intelligence-mind.js`・`kb.json`・`huggingface` が含まれない。

### G-4 実機確認（未検証事項、必ず実施）

| 項目 | 方法 | 判定 |
|---|---|---|
| iPhone（iOS 26以降、2機種以上） | `?eval=1` で生成込みの評価を実行 | 再読み込みの有無、TTFT、tokens/s を記録。再読み込みが続く機種は案内文に明記 |
| ワーカー内WebGPU（Safari） | 有効化時にステータスを見る | 「ワーカー内でWebGPUを利用できない」表示なら、主スレッド実行の代替実装を検討（V5.1には未実装） |
| Android Chrome（8GB級） | 同上 | 同上 |
| メモリ | DevTools／Webインスペクタ | ctx 2048 と 4096 の差を記録 |
| 生成の質 | `eval/human-rubric.md` の盲検A/B | V5 より「事実の正確性」の低評価が減ること |
| 検証器の誤棄却 | 評価モードの `dropped`・`grounded` | 正しい文の削除が多い場合は閾値 0.55 を調整し、`scripts/test-cognition.mjs` と評価を再実行 |

### G-5 知識の追加手順（管理者）

1. `knowledge/editorial.json` に文書を追加（形式は `knowledge/README.md`）。事実・証言・作家の言葉・解釈は `kind` で区別する。
2. 新しい固有名・同義語・英語表現があれば `knowledge/concepts.json` に追加。解釈上の関連は `related`（`reviewed:false`）に入れ、学芸的に確認後 `true` にする。
3. 新しい質問例を `eval/cases.json` に追加（期待する経路・資料ID）。
4. push すると Actions が `kb.json` を再生成し、テストと評価ゲートを通過した場合のみコミットする。

### G-6 調整点（コード内の定数）

| 定数 | 場所 | 既定 |
|---|---|---|
| 端末プロファイル（ctx・資料量・出力係数・時間上限） | `intelligence.js` `deviceProfile()` | full 4096/2200/1.0/90s、lite 2048/1300/0.8/120s、safe 1536/850/0.6/120s |
| 棄権閾値 | `intelligence-mind.js` `respond()` | strength < 0.3、未知語率 ≥ 0.4 |
| 検索の重み | `intelligence-retrieval.js` `search()` | lex 1、概念 0.8、実体 1.4、時間 0.6、RRF k=20 |
| 検証の被覆率 | `intelligence-verify.js` | 日本語 0.55、英語 0.5、自動引用 0.65 |
| 経路別の最大出力 | `intelligence-mind.js` | 280/380/380/220 |

### G-7 ロールバック

`intelligence.html` の読み込みを V5 の2行（`intelligence-knowledge.js`、`intelligence.js`）に戻し、`intelligence.js`・`intelligence-worker.js` を V5 の版に戻せば V5 に復帰できる。V4 には影響しない。`kb.json` が読めない場合、V5.1 は自動的に V5 の資料構築（簡易モード）で動作する。

---

## H. 限界と未検証事項

- **生成文の質は未計測。** 本書作成環境には GPU がなく、Qwen3-0.6B を実行していない。画面テストは同じ通信手順の偽ワーカーで行った。
- **評価セットは実装者が実装と並行して作成した**ため、数値は楽観的。実装者が見ていない質問（G-4・人手評価）で再評価すること。
- iPhone での動作、Safari のワーカー内 WebGPU、メモリ削減量（KVキャッシュの値は構造からの推定）、トークン数（文字数からの推定）は実機で確認が必要。
- 検証は語彙的な対応に基づく。言い換えの多い正しい文を削除することがある一方、資料と同じ語を使った誤った組み合わせ（主語の取り違え等）は見逃しうる。因果の検査は「対応する資料文に因果表現があるか」までで、その因果が同じ事柄かまでは確認しない。
- 概念辞書と解釈上の関連は手作業。現状の `related` はすべて未確認（`reviewed:false`）で、検索の弱い手がかりと「考察の候補」にのみ使う。
- 0.6B モデルの基礎的な読解・推論能力は外部機構では上がらない。V5.1 は「モデルにさせない」ことで正確さを上げる設計であり、自由な長文考察・高度な抽象化の質はモデル能力に依存する。
- 管理者資料が数千文書規模になったら、`kb.json` の分割と遅延読み込み（3MB 超でビルドが失敗する安全装置あり）を実装すること。

### 出典（仕様確認）

- npm `@mlc-ai/web-llm` 0.2.89 パッケージ（`lib/index.js`、`lib/config.d.ts`、`lib/cache_util.d.ts`、`lib/openai_api_protocols/chat_completion.d.ts`、`README.md`）
- WebKit: WebKit Features in Safari 26.0 — https://webkit.org/blog/17333/webkit-features-in-safari-26-0/
- web.dev: WebGPU is now supported in major browsers — https://web.dev/blog/webgpu-supported-major-browsers
- Apple Developer Forums（iPhone の WebContent メモリ上限の報告）— https://developer.apple.com/forums/thread/823061
- “WebGPU feature detection was not enough to run small LLMs on phones” — https://hackernews-dynamic.seasondane.workers.dev/news/48624985
- Qwen3-0.6B 系 config.json（層数・KVヘッド数）— Hugging Face 上の派生モデル設定
