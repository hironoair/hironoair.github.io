# Hirono Intelligence — editorial knowledge

管理者が公開を承認した広野関連の文章のみ `knowledge/editorial.json` に追加する。個人情報や未公開資料を入れない（このリポジトリは公開）。利用者の対話を収集・保存・学習する仕組みはない。

追加・変更して `main` に push すると、GitHub Actions「Hirono Knowledge Build」が `knowledge/kb.json`（意味単位・概念・知識グラフ・年表）を再生成し、回帰テストと評価ゲートを通過した場合のみコミットする。手元では `node scripts/build-knowledge.mjs` で生成できる。モデルの再取得・再学習は不要。

## 文書の形式（schema 1 と互換。V5.1 で任意項目を追加）

```json
{
  "id": "TXT-001",
  "title": "資料の題名",
  "source": "著者・出典",
  "date": "2026-12-10",
  "url": "https://example.org/public-source",
  "status": "approved",
  "kind": "history",
  "epistemic": "fact",
  "reliability": "primary",
  "lang": "ja",
  "tags": ["heritage", "ritual"],
  "entities": ["H001"],
  "concepts": ["torigoya", "community"],
  "relations": [{"s": "torigoya", "p": "evokes", "o": "memory", "status": "interpretation"}],
  "consent": "public",
  "text": "公開を許可された本文"
}
```

| 項目 | 必須 | 意味 |
|---|---|---|
| id / title / source / status / text | ○ | V5 と同じ。`status` が `approved` 以外は検索対象外。本文は最大40,000文字 |
| kind | 任意 | `history` `folklore` `geology` `geography` `record` `project` `statement`（作家ステートメント） `curatorial` `essay` `philosophy` `testimony`（公開証言） |
| epistemic | 任意 | 回答での扱い。`fact`（資料に基づく事実） `tradition`（伝承） `testimony`（証言） `statement`（作家の言葉） `interpretation`（解釈・考察）。省略時は kind から推定 |
| reliability | 任意 | `primary`（一次資料） `secondary` `tertiary` |
| entities / concepts | 任意 | 自動抽出を補う手動リンク（ID は `kb.json` の entities と `knowledge/concepts.json` を参照） |
| relations | 任意 | 資料が述べる関係。`status:"fact"` は本文に明記された関係のみ。それ以外は `interpretation`（回答では「考察」扱い） |
| consent | testimony では必須 | `"public"`：本人が公開に同意済みであること |

ビルド時の自動チェック：ID形式・重複、必須項目、文字数、メールアドレスや携帯電話番号などの個人情報（検出時はビルド失敗）、AIへの命令文らしき記述（警告。回答時には無害化される）。

本文は文・段落単位で約420文字ずつ分割し、固有名・概念・年代を抽出する。事実と証言・考察は、文書ごとの `kind` / `epistemic` で区別する。

## 概念辞書 `knowledge/concepts.json`

同義語・表記揺れ・英語表現（`aliases`）、分類（`broader`）、解釈上の関連（`related`）を管理する。日本語で質問しても英語資料を、英語で質問しても日本語資料を検索できるのはこの辞書による。`related` は回答では事実として扱わない。学芸的に確認したものだけ `"reviewed": true` にする。
