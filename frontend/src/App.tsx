import React, { useCallback, useState, useMemo, useEffect } from 'react';
import ReactFlow, { 
  Background, useNodesState, useEdgesState, ReactFlowProvider, useReactFlow, MarkerType, Handle, Position, type Node, type Edge
} from 'reactflow';
import dagre from 'dagre';
import 'reactflow/dist/style.css';
import 'katex/dist/katex.min.css';
import { InlineMath, BlockMath } from 'react-katex';

// --- Constants ---
const COLORS = {
  bg: '#0a0a0a', sidebar: '#111', card: '#1a1a1a', accent: '#0078d4', text: '#eee', textDim: '#666'
};

const MathText = ({ text }: { text: string }) => {
  if (!text) return null;
  const parts = text.split(/(\$\$.*?\$\$|\$.*?\$)/g);
  return (
    <span>{parts.map((part, i) => {
      if (part.startsWith('$$')) return <BlockMath key={i} math={part.slice(2, -2)} />;
      if (part.startsWith('$')) return <InlineMath key={i} math={part.slice(1, -1)} />;
      return <span key={i}>{part}</span>;
    })}</span>
  );
};

const StackNode = ({ data, selected }: any) => {
  const typeColors: any = { definition: '#0078d4', theorem: '#107c10', lemma: '#ff8c00', proofstep: '#666' };
  return (
    <div style={{ background: 'rgba(20, 20, 20, 0.95)', padding: '15px', borderRadius: '4px', border: selected ? '2px solid #fff' : `1px solid ${data.node_type === 'Chapter' ? '#444' : '#333'}`, color: '#fff', width: data.node_type === 'Chapter' ? '300px' : '220px', textAlign: 'center' }}>
      <div style={{ fontSize: '0.55rem', color: typeColors[(data.node_type || '').toLowerCase()] || '#888', fontWeight: 'bold', marginBottom: '5px' }}>{(data.node_type || '').toUpperCase()}</div>
      <div style={{ fontWeight: 'bold', fontSize: '0.85rem' }}>{data.label}</div>
      <Handle type="target" position={Position.Bottom} style={{ opacity: 0 }} />
      <Handle type="source" position={Position.Top} style={{ opacity: 0 }} />
    </div>
  );
};

const NODE_TYPES = { stack: StackNode };

const LogicalItem = ({ item, allNodes, allEdges, level = 0, autoExpand = false }: any) => {
  const [isExpanded, setIsExpanded] = useState(autoExpand);
  const itemId = String(item.id).trim();
  const prerequisites = useMemo(() => allNodes.filter((n:any) => allEdges.some((e:any) => String(e.target).trim() === itemId && String(e.source).trim() === String(n.id).trim())), [itemId, allNodes, allEdges]);
  const consequences = useMemo(() => String(item.node_type).toLowerCase() === 'proof' ? [] : allNodes.filter((n:any) => String(n.node_type).toLowerCase() !== 'proof' && allEdges.some((e:any) => String(e.source).trim() === itemId && String(e.target).trim() === String(n.id).trim())), [itemId, allNodes, allEdges, item.node_type]);
  const type = (item.node_type || '').toLowerCase();
  const color = type.includes('proof') ? '#666' : (type === 'theorem' ? '#107c10' : '#0078d4');

  return (
    <div style={{ marginBottom: '12px', borderLeft: level > 0 ? `1px solid rgba(255,255,255,0.1)` : 'none', paddingLeft: level > 0 ? '15px' : '0' }}>
      <div onClick={(e) => { e.stopPropagation(); setIsExpanded(!isExpanded); }} style={{ padding: '10px 15px', background: 'rgba(255,255,255,0.03)', border: `1px solid ${isExpanded ? color : 'rgba(255,255,255,0.1)'}`, borderRadius: '6px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div><div style={{ fontSize: '0.55rem', color: color, fontWeight: 'bold' }}>{(item.node_type || 'INFO').toUpperCase()}</div><div style={{ fontWeight: 'bold', fontSize: '0.85rem', color: '#eee' }}>{item.label}</div></div>
        <div style={{ color: '#444', fontSize: '0.7rem' }}>{isExpanded ? '▲' : '▼'}</div>
      </div>
      {isExpanded && (
        <div style={{ marginTop: '10px', padding: '15px', background: 'rgba(0,0,0,0.2)', borderRadius: '6px' }}>
          <div style={{ fontSize: '1rem', color: '#ccc', lineHeight: '1.6', marginBottom: '20px' }}><MathText text={item.content_latex} /></div>
          {prerequisites.length > 0 && <div style={{ marginTop: '20px' }}><div style={{ fontSize: '0.6rem', color: '#0078d4', marginBottom: '10px', fontWeight: 'bold' }}>← PREREQUISITES</div>{prerequisites.map((p:any) => <LogicalItem key={`pre-${p.id}`} item={p} allNodes={allNodes} allEdges={allEdges} level={level + 1} />)}</div>}
          {consequences.length > 0 && <div style={{ marginTop: '20px', borderTop: '1px solid #222', paddingTop: '15px' }}><div style={{ fontSize: '0.6rem', color: '#107c10', marginBottom: '10px', fontWeight: 'bold' }}>→ DERIVED</div>{consequences.map((c:any) => <LogicalItem key={`con-${c.id}`} item={c} allNodes={allNodes} allEdges={allEdges} level={level + 1} />)}</div>}
        </div>
      )}
    </div>
  );
};

function FlowContent() {
  const [viewMode, setViewMode] = useState<'DASHBOARD' | 'TOWER' | 'LAB'>('DASHBOARD');
  const [library, setLibrary] = useState<{towers: any[], folders: any[], active_tasks: any[]}>({ towers: [], folders: [], active_tasks: [] });
  const [allData, setAllData] = useState<any>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [currentLabData, setCurrentLabData] = useState<any>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const { fitView } = useReactFlow();

  const loadLibrary = async () => {
    try {
      const res = await fetch('http://localhost:8000/towers');
      if (res.ok) setLibrary(await res.json());
    } catch (e) { console.error(e); }
  };

  useEffect(() => {
    loadLibrary();
    const interval = setInterval(loadLibrary, 5000); // 5秒おきに進捗を確認
    return () => clearInterval(interval);
  }, []);

  const updateGraph = (data: any) => {
    if (!data || !data.nodes) return;
    const normalizedNodes = data.nodes.map((n: any) => ({ ...n, id: String(n.id).trim() }));
    const normalizedEdges = (data.edges || []).map((e: any) => ({
      source: String(e.source_id || e.source).trim(), target: String(e.target_id || e.target).trim(),
      type: String(e.rel_type || e.type || 'DEPENDS_ON').toUpperCase()
    }));
    setAllData({ nodes: normalizedNodes, edges: normalizedEdges });
    const milestones = normalizedNodes.filter((n: any) => !(n.node_type || '').toLowerCase().includes('proof'));
    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: 'BT', ranksep: 80, nodesep: 40 });
    g.setDefaultEdgeLabel(() => ({}));
    milestones.forEach(n => g.setNode(n.id, { width: 220, height: 80 }));
    normalizedEdges.forEach(e => { if(g.node(e.source) && g.node(e.target)) g.setEdge(e.source, e.target); });
    try {
      dagre.layout(g);
      setNodes(milestones.map(n => ({ id: n.id, type: 'stack', data: n, position: { x: g.node(n.id).x, y: g.node(n.id).y } })));
      setEdges(normalizedEdges.filter(e => g.node(e.source) && g.node(e.target)).map((e, i) => ({ id: `e-${i}`, source: e.source, target: e.target, animated: true, markerEnd: { type: MarkerType.ArrowClosed, color: '#444' }, style: { stroke: '#444', strokeWidth: 1.5 } })));
      setTimeout(() => fitView({ duration: 800, padding: 0.2 }), 100);
    } catch (err) { console.error(err); }
  };

  const currentFolderName = selectedFolderId ? library.folders.find(f => f.id === selectedFolderId)?.name : 'All Towers';

  if (viewMode === 'DASHBOARD') {
    return (
      <div style={{ display: 'flex', width: '100vw', height: '100vh', background: COLORS.bg, color: COLORS.text }}>
        {/* Sidebar */}
        <div style={{ width: '280px', background: COLORS.sidebar, borderRight: '1px solid #222', padding: '24px', display: 'flex', flexDirection: 'column' }}>
          <h2 style={{ fontSize: '0.8rem', color: '#444', letterSpacing: '2px', marginBottom: '32px' }}>LIBRARY</h2>
          <div onClick={() => setSelectedFolderId(null)} style={{ padding: '10px', borderRadius: '6px', background: !selectedFolderId ? '#222' : 'transparent', color: !selectedFolderId ? '#fff' : '#888', cursor: 'pointer', marginBottom: '8px', fontSize: '0.9rem' }}>All Towers</div>
          <div style={{ marginTop: '24px', marginBottom: '12px', fontSize: '0.65rem', color: '#333', fontWeight: 'bold' }}>FOLDERS</div>
          {library.folders.map(f => (
            <div key={f.id} style={{ padding: '10px', borderRadius: '6px', background: selectedFolderId === f.id ? '#222' : 'transparent', cursor: 'pointer', marginBottom: '4px', color: selectedFolderId === f.id ? '#fff' : '#888', fontSize: '0.9rem' }} onClick={() => setSelectedFolderId(f.id)}>📁 {f.name}</div>
          ))}
          
          {/* Active Tasks (Processing/Failed Status) */}
          {library.active_tasks.length > 0 && (
            <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {library.active_tasks.map(t => (
                <div key={t.id} style={{ 
                  padding: '12px', 
                  background: t.status === 'failed' ? 'rgba(212,31,0,0.1)' : 'rgba(0,120,212,0.1)', 
                  borderRadius: '8px', 
                  border: `1px solid ${t.status === 'failed' ? '#d41f00' : '#0078d4'}` 
                }}>
                  <div style={{ fontSize: '0.6rem', color: t.status === 'failed' ? '#ff6666' : '#0078d4', fontWeight: 'bold', marginBottom: '8px', display: 'flex', justifyContent: 'space-between' }}>
                    <span>{t.status === 'failed' ? 'ANALYSIS FAILED' : 'ANALYZING PDF...'}</span>
                    {t.status === 'failed' && (
                      <span onClick={async () => {
                        await fetch(`http://localhost:8000/tasks/${t.id}`, { method: 'DELETE' });
                        loadLibrary();
                      }} style={{ cursor: 'pointer', fontSize: '0.8rem', padding: '5px' }}>✕</span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: '#eee', display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                    {t.status !== 'failed' && <div style={{ minWidth: '10px', height: '10px', border: '2px solid #0078d4', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 1s linear infinite', marginTop: '3px' }}></div>}
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 'bold', marginBottom: '4px' }}>{t.filename}</div>
                      {t.status === 'failed' && <div style={{ fontSize: '0.65rem', color: '#f88', lineHeight: '1.4' }}>{t.error}</div>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>

        {/* Main Content Area */}
        <div style={{ flex: 1, padding: '40px 60px', overflowY: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '40px' }}>
            <h1 style={{ fontSize: '2rem', fontWeight: 'bold' }}>{currentFolderName}</h1>
            <label style={{ background: COLORS.accent, color: '#fff', padding: '10px 24px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.9rem' }}>
              <input type="file" style={{ display: 'none' }} onChange={async (e) => {
                const file = e.target.files?.[0]; if (!file) return;
                const fd = new FormData(); fd.append('file', file);
                await fetch('http://localhost:8000/upload-pdf', { method: 'POST', body: fd });
                loadLibrary(); // 即座に反映（タスクとして表示）
              }} />Import PDF
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '20px' }}>
            {!selectedFolderId && library.folders.map(f => (
              <div key={f.id} onClick={() => setSelectedFolderId(f.id)} style={{ background: COLORS.card, border: '1px solid #222', borderRadius: '12px', padding: '24px', height: '180px', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', cursor: 'pointer' }}><div style={{ fontSize: '3rem' }}>📁</div><div style={{ fontSize: '1.1rem', fontWeight: 'bold' }}>{f.name}</div></div>
            ))}
            {library.towers.filter(t => t.folder_id === selectedFolderId).map(tower => (
              <div key={tower.id} style={{ background: COLORS.card, border: '1px solid #222', borderRadius: '12px', padding: '24px', height: '180px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div onClick={async () => { const res = await fetch(`http://localhost:8000/graph/${tower.id}`); if(res.ok) { updateGraph(await res.json()); setViewMode('TOWER'); } }} style={{ cursor: 'pointer', flex: 1 }}><div style={{ fontSize: '2rem' }}>📄</div><div style={{ fontSize: '1.1rem', fontWeight: 'bold' }}>{tower.name}</div></div>
                <button onClick={async () => { if(confirm('Delete?')) { await fetch(`http://localhost:8000/graph/${tower.id}`, { method: 'DELETE' }); loadLibrary(); } }} style={{ background: '#300', color: '#f66', border: 'none', fontSize: '0.7rem', padding: '4px 8px', borderRadius: '4px', cursor: 'pointer' }}>Delete</button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ width: '100vw', height: '100vh', background: '#020202', display: 'flex', flexDirection: 'column' }}>
      {viewMode === 'LAB' ? (
        <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '20px', borderBottom: '1px solid #222', display: 'flex', gap: '15px', alignItems: 'center', background: '#0a0a0a', color: '#fff' }}>
            <button onClick={() => setViewMode('TOWER')} style={{ background: '#222', border: 'none', color: '#fff', padding: '8px 15px', borderRadius: '4px', cursor: 'pointer' }}>← TOWER</button>
            <div style={{ fontSize: '0.8rem', color: '#555' }}>DEEP DRILL-DOWN: {currentLabData?.label}</div>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '50px 15%', color: '#eee' }}>
            <h1 style={{ fontSize: '2.5rem', textAlign: 'center', marginBottom: '40px' }}>{currentLabData?.label}</h1>
            <div style={{ background: '#111', padding: '40px', borderRadius: '12px', border: '1px solid #333', textAlign: 'center', marginBottom: '60px' }}><MathText text={currentLabData?.content_latex} /></div>
            <div style={{ borderTop: '1px solid #222', paddingTop: '40px' }}><LogicalItem item={currentLabData} allNodes={allData.nodes} allEdges={allData.edges} autoExpand={true} /></div>
          </div>
        </div>
      ) : (
        <>
          <header style={{ padding: '1.5rem', zIndex: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #111', color: '#eee' }}>
            <button onClick={() => setViewMode('DASHBOARD')} style={{ background: '#000', border: '1px solid #222', color: '#fff', padding: '8px 15px', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8rem' }}>← LIBRARY</button>
            <h1 style={{ fontSize: '0.8rem', color: '#444', letterSpacing: '3px' }}>LOGICAL TOWER</h1>
          </header>
          <div style={{ flex: 1, position: 'relative' }}>
            <ReactFlow nodes={nodes} edges={edges} nodeTypes={NODE_TYPES} onNodeDoubleClick={(_, n) => { setCurrentLabData(n.data); setViewMode('LAB'); }} fitView>
              <Background color="#0a0a0a" gap={40} />
            </ReactFlow>
          </div>
        </>
      )}
    </div>
  );
}

export default function App() { return (<ReactFlowProvider><FlowContent /></ReactFlowProvider>); }
