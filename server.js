import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(__dirname, 'data', 'leads.csv');

const CSV_COLUMNS = [
  'id', 'nome', 'empresa', 'cargo', 'setor', 'faturamento',
  'conexao', 'segmento', 'tensao', 'estagio', 'score',
  'proximaAcao', 'canal', 'url', 'hsContactId', 'hsDealId', 'historico',
];

function readLeads() {
  if (!fs.existsSync(DATA_FILE)) return [];
  const content = fs.readFileSync(DATA_FILE, 'utf-8');
  if (!content.trim()) return [];
  try {
    const records = parse(content, { columns: true, skip_empty_lines: true, relax_quotes: true });
    return records.map(r => ({
      ...r,
      estagio: parseInt(r.estagio) || 0,
      score: parseInt(r.score) || 0,
      historico: r.historico ? JSON.parse(r.historico) : [],
      hsContactId: r.hsContactId || null,
      hsDealId: r.hsDealId || null,
    }));
  } catch (e) {
    console.error('Erro ao ler CSV:', e.message);
    return [];
  }
}

function writeLeads(leads) {
  const records = leads.map(l => ({
    id:          l.id || '',
    nome:        l.nome || '',
    empresa:     l.empresa || '',
    cargo:       l.cargo || '',
    setor:       l.setor || '',
    faturamento: l.faturamento || '',
    conexao:     l.conexao || '',
    segmento:    l.segmento || '',
    tensao:      l.tensao || '',
    estagio:     l.estagio ?? 0,
    score:       l.score ?? 0,
    proximaAcao: l.proximaAcao || '',
    canal:       l.canal || '',
    url:         l.url || '',
    hsContactId: l.hsContactId || '',
    hsDealId:    l.hsDealId || '',
    historico:   JSON.stringify(l.historico || []),
  }));
  const output = stringify(records, { header: true, columns: CSV_COLUMNS });
  fs.writeFileSync(DATA_FILE, output, 'utf-8');
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.get('/api/leads', (req, res) => {
  res.json(readLeads());
});

app.put('/api/leads', (req, res) => {
  try {
    writeLeads(req.body);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.listen(3001, () => console.log('API rodando em http://localhost:3001'));
