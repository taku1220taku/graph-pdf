import os
import json
import re
from google import genai
from google.genai import types
import fitz  # PyMuPDF
from typing import List, Dict, Any
from .models import KnowledgeGraph

class PDFParser:
    async def parse_pdf(self, file_path: str) -> str:
        try:
            text = ""
            with fitz.open(file_path) as doc:
                for page in doc:
                    text += f"\n== Page {page.number + 1} ==\n"
                    text += page.get_text()
            return text[:40000]
        except Exception as e:
            print(f"ERROR: PDF Parsing Error: {e}")
            return ""

def dirty_json_fixer(text: str) -> str:
    """LLMが生成する不完全なJSONを修正する"""
    if "```" in text:
        match = re.search(r'```(?:json)?\s*(.*?)\s*```', text, re.DOTALL)
        if match:
            text = match.group(1)
    text = text.strip()
    
    # JSON部分のみを抽出
    start_idx = text.find('{')
    end_idx = text.rfind('}')
    if start_idx != -1 and end_idx != -1:
        text = text[start_idx:end_idx + 1]

    # バックスラッシュの修正（LaTeX用）
    # JSONの文字列内にあるバックスラッシュが、有効なエスケープ（\"や\\nなど）でない場合に \\ に置き換える
    def fix_backslashes_in_string(match):
        s = match.group(0)
        # すでにエスケープされているものは保護しつつ、単一の \ を \\ に変換
        # 有効なエスケープシーケンス: \", \\, \/, \b, \f, \n, \r, \t, \uXXXX
        return re.sub(r'\\(?![\\\"/bfnrtu])', r'\\\\', s)

    text = re.sub(r'\".*?\"', fix_backslashes_in_string, text, flags=re.DOTALL)

    # 制御文字（改行など）をJSON文字列内でエスケープ
    def escape_control_chars(match):
        return match.group(0).replace('\n', '\\n').replace('\r', '\\r').replace('\t', '\\t')
    text = re.sub(r'\".*?\"', escape_control_chars, text, flags=re.DOTALL)
    
    # 末尾のカンマなどを削除
    text = re.sub(r',\s*([\]}])', r'\1', text)
    return text

class LLMGraphExtractor:
    def __init__(self, api_key: str):
        # 最新の google-genai SDK Client
        self.client = genai.Client(api_key=api_key)

    async def repair_json(self, broken_json: str) -> str:
        """AI(Flash)にJSONを修復させる"""
        try:
            response = self.client.models.generate_content(
                model='gemini-2.5-flash',
                contents=f"FIX THIS JSON. Ensure double backslashes for LaTeX. Return ONLY fix:\n{broken_json}"
            )
            return dirty_json_fixer(response.text)
        except:
            return broken_json

    async def extract_graph(self, text: str) -> KnowledgeGraph:
        if not text or len(text) < 10:
            return KnowledgeGraph(nodes=[], edges=[])

        prompt = """
        Extract a logical knowledge graph from this academic text into a VALID JSON.
        
        【CRITICAL: LATEX AND JSON RULES】
        1. "content_latex": ALL backslashes MUST be doubled. (e.g., "\\\\sum" is correct, "\sum" is WRONG).
        2. DO NOT include raw control characters (newlines) inside JSON strings. Use "\\n".
        3. Ensure every node has a unique "id".

        【JSON SCHEMA】
        {
          "nodes": [{"id": "...", "label": "...", "node_type": "Chapter|Section|Definition|Theorem|Lemma|ProofStep", "content_latex": "..."}],
          "edges": [{"source_id": "...", "target_id": "...", "rel_type": "DEPENDS_ON|PROVES"}]
        }

        TEXT:
        """ + text
        
        # 試行するモデルの優先順位リスト
        models_to_try = [
            "gemini-1.5-pro",    # 最も安定して正確な構造を出せる
            "gemini-2.0-flash",  # 最新の高速モデル
            "gemini-1.5-flash",  # 高速な安定版
            "gemini-2.5-pro",
            "gemini-2.5-flash"
        ]

        for model_name in models_to_try:
            try:
                print(f"DEBUG: Attempting extraction with {model_name}...")
                response = self.client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type='application/json'
                    )
                )
                
                cleaned = dirty_json_fixer(response.text)
                try:
                    data = json.loads(cleaned, strict=False)
                except:
                    print(f"WARNING: Initial parse failed for {model_name}. Repairing...")
                    repaired = await self.repair_json(cleaned)
                    data = json.loads(repaired, strict=False)

                # Remap keys
                if "nodes" in data:
                    for n in data["nodes"]:
                        if "type" in n: n["node_type"] = n.pop("type")
                if "edges" in data:
                    for e in data["edges"]:
                        if "source" in e: e["source_id"] = e.pop("source")
                        if "target" in e: e["target_id"] = e.pop("target")
                        if "type" in e: e["rel_type"] = e.pop("type")

                return KnowledgeGraph(**data)
            except Exception as e:
                print(f"ERROR ({model_name}): {e}")
                continue

        # すべてのモデルが失敗した場合
        error_msg = f"CRITICAL: All models ({', '.join(models_to_try)}) failed to extract the graph due to quota, 503, or parsing errors."
        print(error_msg)
        raise Exception(error_msg)
