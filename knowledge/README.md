# Hirono Intelligence — editorial knowledge

管理者が公開を承認した広野関連の文章のみ knowledge/editorial.json に追加する。個人情報や未公開資料を入れない（このリポジトリは公開）。利用者の対話を収集・保存・学習する仕組みはない。

1文書の形式:

```json
{"id":"TXT-001","title":"資料の題名","source":"著者・出典","date":"2026-12-10","url":"https://example.org/public-source","status":"approved","tags":["heritage","ritual"],"text":"公開を許可された本文"}
```

url は任意。status が approved 以外の文書は検索対象外。未公開の文書はこのファイルに置かない。本文は最大40,000文字、約650文字ずつ分割して検索する。事実と証言・考察を明記する。本文提供後に管理者が更新し、モデルの再取得・再学習は不要。
