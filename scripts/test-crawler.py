import unittest
import datetime as dt
import runpy
from pathlib import Path
_mod=runpy.run_path(str(Path(__file__).with_name('crawl-knowledge.py')))
extract_facts,source_for,canonical,Page=(_mod[k] for k in ('extract_facts','source_for','canonical','Page'))
class KnowledgeTest(unittest.TestCase):
    def test_population(self):
        u='https://www.town.hirono.fukushima.jp/index.html'
        a=extract_facts('実質人口 5,060人（11月末現在） 戸籍のまど 令和8年11月末現在 世帯数 2,376世帯(-5) 総人口4,447人(-18)',u,'2026-12-10T00:00:00+00:00')
        if dt.date.today()>=dt.date(2026,11,30):
            self.assertEqual({x['key']:x['value'] for x in a},{'population':4447,'households':2376,'actual_population':5060})
            self.assertTrue(all(x['asOf']=='2026-11-30' for x in a))
        self.assertEqual(extract_facts('総人口 999人',u,'2026-12-10'),[])
    def test_area(self):
        a=extract_facts('更新日 2026年7月1日 概要 面積 58.63平方キロメートル','https://www.town.hirono.fukushima.jp/chousei/introduction/1002277.html','2026-12-10')
        if dt.date.today()>=dt.date(2026,7,1):self.assertEqual(a[0]['value'],58.63)
    def test_scope(self):
        self.assertIsNone(source_for('https://example.com/'))
        self.assertIsNone(source_for('https://hironoart.net/wp-admin/'))
        self.assertIsNone(canonical('https://hironoart.net/?q=private'))
        self.assertIsNotNone(source_for('https://hironoart.net/projects'))
    def test_html(self):
        p=Page();p.feed('<title>地域情報</title><h1>人口</h1><script>ignored</script><a href="/a" rel="nofollow">a</a>')
        self.assertEqual(p.title,['地域情報']);self.assertNotIn('ignored',p.body);self.assertEqual(p.links,[])
if __name__=='__main__':unittest.main()
