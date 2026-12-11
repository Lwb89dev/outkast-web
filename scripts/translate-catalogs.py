"""Rebuild checked-in UI catalogs locally with open-source models. No user data.
Requires CTranslate2, transformers 4.57.6, torch (CPU), sentencepiece and huggingface-hub.
M2M100: MIT; OPUS-MT English→Maltese: Apache-2.0. Model revisions are pinned.
"""
import json,re,time,os
from pathlib import Path
import ctranslate2
from transformers import M2M100Tokenizer, MarianTokenizer
from huggingface_hub import snapshot_download
ROOT=Path(__file__).resolve().parents[1]
LOCALES=ROOT/'public/locales'
BASE=json.loads((LOCALES/'it.json').read_text())
M2M='gn64/M2M100_418M_CTranslate2'; M2M_REV='18e406c615ef2991fa74d53734bf66b0a6b10cb4'
SOURCE_REV='55c2e61bbf05dfb8d7abccdc3fae6fc8512fd636'
MT_REV='c0ce1eed30f6c419955730df41faffb3f0b1119c'
model=snapshot_download(M2M,revision=M2M_REV,allow_patterns=['*.json','*.model','model.bin','README.md','LICENSE*'])
tok=M2M100Tokenizer.from_pretrained('facebook/m2m100_418M',revision=SOURCE_REV,src_lang='it')
translator=ctranslate2.Translator(model,device='cpu',compute_type='int8',intra_threads=8,inter_threads=2)
LANGUAGES=['en','bg','cs','da','de','el','es','et','fi','fr','ga','hr','hu','ja','lt','lv','nl','pl','pt','ro','ru','sk','sl','sv','zh']
# Preserve placeholders exactly; translate static spans independently when present.
PROTECTED = r'\{\d+\}|OUTKAST|Nostr|NWC|Blossom|BOLT11|NIP-\d+|HTTPS|NIP|nsec|npub|nostrconnect'
def token(value): return re.fullmatch(PROTECTED,value) is not None
def pieces(text): return re.split('('+PROTECTED+')',text)
def needed(text,old): return text not in old or any(part not in old[text] for part in pieces(text) if token(part) and not re.fullmatch(r'\{\d+\}',part))
def translate_spans(texts,lang):
 spans=list(dict.fromkeys(p.strip() for text in texts for p in pieces(text) if p.strip() and not token(p)))
 values={};
 for start in range(0,len(spans),32):
  part=spans[start:start+32]; inputs=[tok.convert_ids_to_tokens(tok.encode(x)) for x in part]
  results=translator.translate_batch(inputs,target_prefix=[['__'+lang+'__']]*len(inputs),beam_size=2,max_decoding_length=256,max_batch_size=16)
  for source,result in zip(part,results):values[source]=tok.decode(tok.convert_tokens_to_ids(result.hypotheses[0]),skip_special_tokens=True).strip()
 return {text:''.join(p if token(p) or not p.strip() else (' ' if p[:1].isspace() else '')+values[p.strip()]+(' ' if p[-1:].isspace() else '') for p in pieces(text)) for text in texts}
for language in LANGUAGES:
 path=LOCALES/(language+'.json');old=json.loads(path.read_text()) if path.exists() else {}
 missing=[text for text in BASE if needed(text,old)]
 started=time.time();print(language,len(missing),'messages',flush=True)
 if missing:old.update(translate_spans(missing,language))
 output={key:old[key] for key in BASE}
 path.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n')
 print(language,'done',round(time.time()-started,1),'s',flush=True)
# Maltese is not in M2M100: convert pinned OPUS weights locally, then translate English.
mt_model=snapshot_download('Helsinki-NLP/opus-mt-en-mt',revision=MT_REV,allow_patterns=['*.json','*.spm','*.bin','*.safetensors','README.md'])
converted=Path('/tmp/outkast-opus-en-mt-ct2')
if not (converted/'model.bin').exists():
 from ctranslate2.converters import TransformersConverter
 TransformersConverter(mt_model).convert(str(converted),quantization='int8',force=True)
mt_tok=MarianTokenizer.from_pretrained(mt_model)
mt=ctranslate2.Translator(str(converted),device='cpu',compute_type='int8',intra_threads=8,inter_threads=2)
path=LOCALES/'mt.json';old=json.loads(path.read_text()) if path.exists() else {};en=json.loads((LOCALES/'en.json').read_text());missing=[x for x in BASE if needed(x,old)]
for i in range(0,len(missing),32):
 keys=missing[i:i+32]; spans=list(dict.fromkeys(p.strip() for key in keys for p in pieces(en[key]) if p.strip() and not token(p)))
 results=mt.translate_batch([mt_tok.convert_ids_to_tokens(mt_tok.encode(x)) for x in spans],beam_size=2,max_decoding_length=256,max_batch_size=16)
 values={x:mt_tok.decode(mt_tok.convert_tokens_to_ids(r.hypotheses[0]),skip_special_tokens=True).strip() for x,r in zip(spans,results)}
 for key in keys:old[key]=''.join(p if token(p) or not p.strip() else (' ' if p[:1].isspace() else '')+values[p.strip()]+(' ' if p[-1:].isspace() else '') for p in pieces(en[key]))
 print('mt',i+len(keys),'/',len(missing),flush=True)
path.write_text(json.dumps({key:old[key] for key in BASE},ensure_ascii=False,indent=2)+'\n')
(LOCALES/'provenance.json').write_text(json.dumps({'method':'local machine translation with manual UI overrides','source':'it','m2m100':{'model':M2M,'revision':M2M_REV,'originalRevision':SOURCE_REV,'license':'MIT'},'maltese':{'model':'Helsinki-NLP/opus-mt-en-mt','revision':MT_REV,'license':'Apache-2.0'},'review':'Machine-generated baseline; native-speaker review remains advisable.'},indent=2)+'\n')
