from pydantic import BaseModel, Field
from typing import List, Optional, Dict

class ConceptNode(BaseModel):
    id: str
    label: str
    node_type: str = "Concept"
    content_latex: str
    metadata: Dict = Field(default_factory=dict)

class Relation(BaseModel):
    source_id: str
    target_id: str
    rel_type: str

class KnowledgeGraph(BaseModel):
    nodes: List[ConceptNode]
    edges: List[Relation]
