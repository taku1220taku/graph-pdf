from fastapi import FastAPI, UploadFile, File, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from typing import List, Optional, Dict
import os
import shutil
import json
import uuid
from datetime import datetime
from dotenv import load_dotenv
from .models import KnowledgeGraph

load_dotenv()

app = FastAPI(title="Academic Knowledge Topology API")

API_KEY = os.getenv("GOOGLE_API_KEY")
GRAPHS_DIR = "backend/uploads/graphs" if os.path.exists("backend") else "uploads/graphs"
CONFIG_FILE = os.path.join(GRAPHS_DIR, "library_config.json")
os.makedirs(GRAPHS_DIR, exist_ok=True)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"],
)

# --- Task Tracking ---
# tasks = { task_id: {"filename": str, "status": "processing" | "completed" | "failed"} }
tasks = {}

def load_config():
    if os.path.exists(CONFIG_FILE):
        try:
            with open(CONFIG_FILE, "r") as f: return json.load(f)
        except: pass
    return {"folders": [], "assignments": {}}

def save_config(config):
    with open(CONFIG_FILE, "w") as f: json.dump(config, f, indent=2)

from .parser import PDFParser, LLMGraphExtractor
parser = PDFParser()
extractor = LLMGraphExtractor(api_key=API_KEY) if API_KEY else None

async def background_extraction(task_id: str, temp_path: str, filename: str):
    try:
        # 1. PDF解析
        parsed_text = await parser.parse_pdf(temp_path)
        if not parsed_text:
            raise Exception("PDF contains no readable text or is corrupted.")
            
        # 2. グラフ抽出 (ここで失敗すると parser.py が Exception を投げる)
        graph_data = await extractor.extract_graph(parsed_text)
        
        # 3. 成功した場合のみ保存
        graph_id = filename.replace(".pdf", "")
        save_path = os.path.join(GRAPHS_DIR, f"{graph_id}.json")
        with open(save_path, "w", encoding="utf-8") as f:
            f.write(graph_data.model_dump_json(indent=2))
        
        tasks[task_id]["status"] = "completed"
    except Exception as e:
        error_msg = str(e)
        print(f"ERROR in task {task_id}: {error_msg}")
        tasks[task_id]["status"] = "failed"
        tasks[task_id]["error"] = error_msg
    finally:
        if os.path.exists(temp_path): os.remove(temp_path)

@app.get("/towers")
async def list_towers():
    config = load_config()
    files = [f.replace(".json", "") for f in os.listdir(GRAPHS_DIR) if f.endswith(".json") and f != "library_config.json"]
    towers = []
    for fid in files:
        path = os.path.join(GRAPHS_DIR, f"{fid}.json")
        try:
            stats = os.stat(path)
            towers.append({
                "id": fid, "name": fid,
                "updated_at": datetime.fromtimestamp(stats.st_mtime).isoformat(),
                "folder_id": config["assignments"].get(fid)
            })
        except: continue
    
    # 進行中または失敗したタスクも一緒に返す
    active_tasks = [{"id": tid, **data} for tid, data in tasks.items() if data["status"] in ["processing", "failed"]]
    return {"towers": towers, "folders": config["folders"], "active_tasks": active_tasks}

@app.post("/upload-pdf")
async def upload_pdf(background_tasks: BackgroundTasks, file: UploadFile = File(...)):
    task_id = str(uuid.uuid4())
    temp_path = f"uploads/{file.filename}"
    os.makedirs("uploads", exist_ok=True)
    with open(temp_path, "wb") as buffer: shutil.copyfileobj(file.file, buffer)
    
    tasks[task_id] = {"filename": file.filename, "status": "processing"}
    background_tasks.add_task(background_extraction, task_id, temp_path, file.filename)
    
    return {"task_id": task_id, "status": "accepted"}

@app.get("/graph/{graph_id}", response_model=KnowledgeGraph)
async def get_graph(graph_id: str):
    path = os.path.join(GRAPHS_DIR, f"{graph_id}.json")
    if not os.path.exists(path): raise HTTPException(status_code=404)
    with open(path, "r", encoding="utf-8") as f: return KnowledgeGraph(**json.load(f))

@app.post("/folders")
async def create_folder(name: str):
    config = load_config()
    fid = f"f_{int(datetime.now().timestamp())}"
    config["folders"].append({"id": fid, "name": name})
    save_config(config)
    return {"id": fid}

@app.put("/folders/{folder_id}")
async def rename_folder(folder_id: str, name: str):
    config = load_config()
    for f in config["folders"]:
        if f["id"] == folder_id:
            f["name"] = name
            save_config(config)
            return {"status": "ok"}
    raise HTTPException(status_code=404)

@app.delete("/folders/{folder_id}")
async def delete_folder(folder_id: str):
    config = load_config()
    config["folders"] = [f for f in config["folders"] if f["id"] != folder_id]
    to_delete = [gid for gid, fid in config["assignments"].items() if fid == folder_id]
    for gid in to_delete: del config["assignments"][gid]
    save_config(config)
    return {"status": "ok"}

@app.post("/move")
async def move_to_folder(graph_id: str, folder_id: Optional[str] = None):
    config = load_config()
    if folder_id and folder_id != "" and folder_id != "null": config["assignments"][graph_id] = folder_id
    elif graph_id in config["assignments"]: del config["assignments"][graph_id]
    save_config(config)
    return {"status": "ok"}

@app.delete("/graph/{graph_id}")
async def delete_graph(graph_id: str):
    path = os.path.join(GRAPHS_DIR, f"{graph_id}.json")
    if os.path.exists(path): os.remove(path)
    config = load_config()
    if graph_id in config["assignments"]: del config["assignments"][graph_id]
    save_config(config)
    return {"status": "ok"}

@app.delete("/tasks/{task_id}")
async def delete_task(task_id: str):
    if task_id in tasks:
        del tasks[task_id]
        return {"status": "ok"}
    raise HTTPException(status_code=404)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
