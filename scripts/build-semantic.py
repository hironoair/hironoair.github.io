"""Build the MIT-licensed static encoder into a compact, browser-only int8 asset."""
import hashlib, json, pathlib, struct, tempfile, urllib.request
import numpy as np
from safetensors.numpy import load_file
from tokenizers import Tokenizer
REPO="flowercomputers/bekko-static-v1-slim-32k"
REV="59f436413cb1524b13a7256643b93a63ce037406"
SHA="aa7ef773bff3bae8ba406283b4c1dc1b1fc2fd07005f233f1fb35f3b6a13981d"
DIMS=[(128,'semantic-v1.bin',6_000_000),(384,'semantic-deep-v1.bin',14_000_000)]
def download(name,limit):
    url=f"https://huggingface.co/{REPO}/resolve/{REV}/{name}"
    with urllib.request.urlopen(url,timeout=90) as r:
        data=r.read(limit+1)
    if len(data)>limit: raise ValueError("download limit")
    return data
def main():
    raw=download("model.safetensors",70_000_000)
    if hashlib.sha256(raw).hexdigest()!=SHA: raise ValueError("model hash mismatch")
    tokraw=download("tokenizer.json",1_000_000)
    tok=Tokenizer.from_str(tokraw.decode())
    config=json.loads(tokraw)
    if config["model"]["type"]!="WordPiece" or len(config["model"]["vocab"])!=32000: raise ValueError("unexpected tokenizer")
    with tempfile.TemporaryDirectory() as td:
        p=pathlib.Path(td)/"model.safetensors";p.write_bytes(raw)
        tensors=load_file(str(p))
        mats=[a for a in tensors.values() if a.shape==(32000,1024)]
        if len(mats)!=1: raise ValueError("unexpected tensor shape")
        matrix=mats[0][:,:384].astype(np.float32)
    fixtures=[{"text":s,"ids":tok.encode(s,add_special_tokens=False).ids[:256]} for s in ["広野町の歴史","酉小屋と現代アート","福島県の海岸","ＪＲ広野駅","山をめぐる視点","Hello world!","Hirono town's history","What is a traditional festival?","人口は何人ですか？","café & art"]]
    for dim,name,limit in DIMS:
        a=matrix[:,:dim]
        if not np.isfinite(a).all(): raise ValueError("nonfinite model")
        scale=np.max(np.abs(a),axis=1)/127
        scale=np.where(scale>0,scale,1).astype("<f4")
        quant=np.clip(np.rint(a/scale[:,None]),-127,127).astype(np.int8)
        header=json.dumps({"version":1,"model":REPO,"revision":REV,"dim":dim,"rows":32000,"tokenizer":config,"fixtures":fixtures},ensure_ascii=False,separators=(",",":")).encode()
        out=struct.pack("<I",len(header))+header+scale.tobytes()+quant.tobytes()
        assert len(out)<limit
        pathlib.Path("knowledge",name).write_bytes(out)
        print(name,len(out),"bytes")
if __name__=="__main__": main()
