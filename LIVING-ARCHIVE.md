# Living Archive / 自動維持管理

毎日 00:17 JST を目安に GitHub Actions の点検を実行（GitHub のスケジュールは遅延する場合あり）。手動実行も可能。
- 登録ID、座標、公開許可、日英名称、JavaScript構文、内部リンク、メニュー順を点検。
- 定期実行では公開情報リンクと気象・海洋・大気質・潮汐の取得先も点検。403・429・タイムアウトはリンク切れと断定しない。
- 結果は Actions のジョブ概要と JSON アーティファクト（30日保存）に記録。エラー時はジョブを失敗とする。
- 営業状況や作品の設置・公開許可の真偽は人による確認が必要。自動的な情報の書き換えは行わない。
- 外部APIに利用者の対話文や位置情報を送信しない。
- Googleスプレッドシートの公開CSV連携は config.js に承認済みURLを設定した場合のみ有効。

Actions: https://github.com/hironoair/hironoair.github.io/actions
