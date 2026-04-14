# Academic Knowledge Topology Platform

論理構造を多層グラフ化する次世代学習プラットフォーム。

## プロジェクト構成
- **/backend**: FastAPI (Python) - PDF解析、LLM抽出、Neo4j統合、SymPy検証。
- **/frontend**: React (TypeScript) + React Flow - インタラクティブなグラフ描画、LaTeXレンダリング。

## セットアップ

### Backend
1. Python 3.9+ をインストール。
2. `cd backend && pip install -r requirements.txt`
3. サーバー起動: `uvicorn app.main:app --reload`

### Frontend
1. Node.js をインストール。
2. `cd frontend && npm install`
3. 開発サーバー起動: `npm run dev`

## 実装フェーズ (Phase 1)
- [x] 基礎アーキテクチャ設計
- [x] FastAPI / React プロジェクトの初期化
- [x] React Flow による初期グラフ描画の統合
- [ ] Marker/Grobid によるPDF解析パイプラインの実装
- [ ] LLMによる論理構造（ノード・エッジ）の抽出ロジックの構築
- [ ] Neo4j へのグラフデータ保存の実装
