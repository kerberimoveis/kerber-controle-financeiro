import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import bcrypt from 'bcryptjs';
import helmet from 'helmet';
import pg from 'pg';
import { validateInvoiceUpdate } from './lib/invoices.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const databaseUrl = process.env.DATABASE_URL;
if (process.env.NODE_ENV === 'production') {
  if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória em produção e deve apontar para o projeto Supabase da Kerber.');
  let databaseHost;
  try { databaseHost = new URL(databaseUrl).hostname; }
  catch { throw new Error('DATABASE_URL inválida. Configure a connection string PostgreSQL do Supabase.'); }
  const isSupabaseHost = databaseHost.endsWith('.supabase.co') || databaseHost.endsWith('.pooler.supabase.com');
  if (!isSupabaseHost) throw new Error('Banco bloqueado: em produção, este sistema aceita exclusivamente o PostgreSQL Supabase autorizado.');
}
const pool = new pg.Pool({
  connectionString: databaseUrl,
  options: '-c search_path=financeiro',
  ...(process.env.NODE_ENV === 'production' ? { ssl: { rejectUnauthorized: true } } : {})
});
const sessionSecret = process.env.SESSION_SECRET;
if (process.env.NODE_ENV === 'production' && (!sessionSecret || sessionSecret.length < 32)) {
  throw new Error('SESSION_SECRET é obrigatória em produção e deve ter pelo menos 32 caracteres.');
}
const PgSession = connectPgSimple(session);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(session({
  store: new PgSession({ pool, schemaName: 'financeiro', tableName: 'user_sessions', createTableIfMissing: true }),
  secret: sessionSecret || 'development-only-change-me',
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 60 * 60 * 1000 }
}));

const audit = async (adminId, action, entityType, entityId = null, details = {}) =>
  pool.query('INSERT INTO audit_log (administrator_id, action, entity_type, entity_id, details) VALUES ($1,$2,$3,$4,$5)', [adminId, action, entityType, entityId, JSON.stringify(details)]);

async function initialize() {
  await pool.query(await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8'));
  const count = await pool.query('SELECT COUNT(*)::int AS n FROM administrators');
  if (count.rows[0].n === 0 && process.env.ADMIN_BOOTSTRAP_EMAIL && process.env.ADMIN_BOOTSTRAP_PASSWORD) {
    const hash = await bcrypt.hash(process.env.ADMIN_BOOTSTRAP_PASSWORD, 12);
    await pool.query('INSERT INTO administrators (name,email,password_hash) VALUES ($1,$2,$3)', ['Administrador inicial', process.env.ADMIN_BOOTSTRAP_EMAIL.toLowerCase(), hash]);
    console.log('Administrador inicial criado a partir das variáveis de ambiente.');
  }
}
const requireAuth = (req,res,next) => req.session.admin ? next() : res.status(401).json({ error: 'Não autenticado.' });
app.get('/api/session', (req,res) => res.json({ authenticated: !!req.session.admin, administrator: req.session.admin || null }));
app.post('/api/login', async (req,res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const result = await pool.query('SELECT id,name,email,password_hash FROM administrators WHERE lower(email)=$1 AND active=TRUE', [email]);
  const admin = result.rows[0];
  if (!admin || !(await bcrypt.compare(password, admin.password_hash))) return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
  req.session.regenerate(async err => {
    if (err) return res.status(500).json({ error: 'Não foi possível iniciar a sessão.' });
    req.session.admin = { id: admin.id, name: admin.name, email: admin.email };
    await audit(admin.id, 'login', 'administrator', admin.id);
    req.session.save(() => res.json({ authenticated: true, administrator: req.session.admin }));
  });
});
app.post('/api/logout', requireAuth, async (req,res) => {
  await audit(req.session.admin.id, 'logout', 'administrator', req.session.admin.id);
  req.session.destroy(() => res.json({ ok: true }));
});
app.get('/api/lookups', requireAuth, async (_req,res) => {
  const [brokerages, brokers, builders] = await Promise.all([
    pool.query('SELECT id,name FROM brokerages WHERE active ORDER BY name'),
    pool.query('SELECT id,brokerage_id,name FROM brokers WHERE active ORDER BY name'),
    pool.query('SELECT id,name FROM builders WHERE active ORDER BY name')
  ]);
  res.json({ brokerages: brokerages.rows, brokers: brokers.rows, builders: builders.rows });
});
app.get('/api/sales', requireAuth, async (_req,res) => {
  const q = await pool.query(`SELECT s.*, br.name AS brokerage_name, b.name AS broker_name, bu.name AS builder_name,
    COALESCE((SELECT json_agg(json_build_object('id',i.id,'slot',i.invoice_slot,'date',i.invoice_date,'number',i.invoice_number,'gross',i.gross_amount,'taxRate',i.tax_rate,'status',i.status,'net',CASE WHEN i.gross_amount IS NULL OR i.tax_rate IS NULL THEN NULL ELSE round(i.gross_amount*(1-i.tax_rate/100),2) END,'receivedAt',i.received_at,'paid',i.paid) ORDER BY i.invoice_slot) FROM invoices i WHERE i.sale_id=s.id),'[]'::json) AS invoices
    FROM sales s JOIN brokerages br ON br.id=s.brokerage_id LEFT JOIN brokers b ON b.id=s.broker_id LEFT JOIN builders bu ON bu.id=s.builder_id ORDER BY s.signature_date DESC,s.id DESC`);
  res.json(q.rows);
});
app.post('/api/sales', requireAuth, async (req,res) => {
  const x=req.body;
  const grossOverride = x.grossCommissionOverride === '' || x.grossCommissionOverride == null ? null : Number(x.grossCommissionOverride);
  const q=await pool.query(`INSERT INTO sales (signature_date,brokerage_id,broker_id,client_name,builder_id,development,cef_signed,gvv,commission_rate,gross_commission_override,expected_tax_rate)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [x.signatureDate,x.brokerageId,x.brokerId||null,x.clientName,x.builderId||null,x.development,!!x.cefSigned,Number(x.gvv),Number(x.commissionRate),grossOverride,Number(x.expectedTaxRate)]);
  await audit(req.session.admin.id,'create','sale',q.rows[0].id,{clientName:x.clientName});
  res.status(201).json({id:q.rows[0].id});
});
app.post('/api/sales/:id/invoices', requireAuth, async (req,res) => {
 const saleId=Number(req.params.id), slot=Number(req.body.slot);
 if (!Number.isInteger(saleId)||saleId<1||![1,2].includes(slot)) return res.status(400).json({error:'Venda ou posição da nota inválida.'});
 const sale=await pool.query('SELECT id FROM sales WHERE id=$1',[saleId]);
 if (!sale.rowCount) return res.status(404).json({error:'Venda não encontrada.'});
 try {
  const q=await pool.query("INSERT INTO invoices (sale_id,invoice_slot,status) VALUES ($1,$2,'aguardando_pedido') RETURNING id",[saleId,slot]);
  await audit(req.session.admin.id,'create','invoice',q.rows[0].id,{saleId,slot});
  res.status(201).json({id:q.rows[0].id});
 } catch(err) { if(err.code==='23505') return res.status(409).json({error:'Esta posição de nota já foi cadastrada para a venda.'}); throw err; }
});
app.patch('/api/invoices/:id', requireAuth, async (req,res) => {
 const id=Number(req.params.id), x=req.body;
 if(!Number.isInteger(id)||id<1) return res.status(400).json({error:'Nota inválida.'});
 const current=await pool.query('SELECT id,sale_id,status,paid FROM invoices WHERE id=$1',[id]);
 if(!current.rowCount) return res.status(404).json({error:'Nota não encontrada.'});
 if(current.rows[0].paid) return res.status(409).json({error:'Uma nota paga não pode ser alterada.'});
 const date=x.date||null, number=String(x.number||'').trim()||null;
 const gross=x.gross===''||x.gross==null?null:Number(x.gross), tax=x.taxRate===''||x.taxRate==null?null:Number(x.taxRate);
 if(gross!==null&&(!Number.isFinite(gross)||gross<0)) return res.status(400).json({error:'Valor da nota inválido.'});
 if(tax!==null&&(!Number.isFinite(tax)||tax<0||tax>100)) return res.status(400).json({error:'Imposto deve estar entre 0 e 100%.'});
 const status=x.status||current.rows[0].status;
 const validationError=validateInvoiceUpdate({status,date,number,gross,taxRate:tax});
 if(validationError) return res.status(400).json({error:validationError});
 const q=await pool.query("UPDATE invoices SET invoice_date=$1,invoice_number=$2,gross_amount=$3,tax_rate=$4,status=$5,updated_at=NOW() WHERE id=$6 RETURNING id,sale_id,status",[date,number,gross,tax,status,id]);
 await audit(req.session.admin.id,'update','invoice',id,{saleId:q.rows[0].sale_id,status,date,number,gross,taxRate:tax});
 res.json({ok:true,status:q.rows[0].status});
});
app.post('/api/invoices/:id/paid', requireAuth, async (req,res) => {
 const date=req.body.receivedAt;
 if(!date||!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)) return res.status(400).json({error:'Informe uma data de recebimento válida.'});
 const q=await pool.query("UPDATE invoices SET paid=TRUE,status='paga',received_at=$1,updated_at=NOW() WHERE id=$2 AND paid=FALSE AND status='aguardando_pagamento' AND invoice_date IS NOT NULL AND invoice_number IS NOT NULL AND gross_amount IS NOT NULL AND tax_rate IS NOT NULL RETURNING id,sale_id",[date,Number(req.params.id)]);
 if(!q.rowCount) return res.status(409).json({error:'Nota não encontrada, já paga ou ainda sem os dados completos de emissão.'});
 await audit(req.session.admin.id,'mark_paid','invoice',q.rows[0].id,{saleId:q.rows[0].sale_id,receivedAt:date});
 res.json({ok:true});
});
app.get('/api/summary', requireAuth, async (_req,res) => {
  const q=await pool.query(`SELECT COUNT(*)::int AS sales_count,
    COALESCE(SUM(COALESCE(gross_commission_override,gvv*commission_rate/100)),0) AS gross_expected,
    COALESCE(SUM(COALESCE(gross_commission_override,gvv*commission_rate/100)*(1-expected_tax_rate/100)),0) AS net_expected
    FROM sales`);
  const i=await pool.query(`SELECT COALESCE(SUM(gross_amount) FILTER (WHERE paid),0) AS paid_gross,
    COALESCE(SUM(gross_amount*(1-tax_rate/100)) FILTER (WHERE paid),0) AS paid_net,
    COUNT(*) FILTER (WHERE paid=FALSE AND invoice_date IS NOT NULL)::int AS pending_invoices
    FROM invoices`);
  res.json({...q.rows[0],...i.rows[0]});
});
app.get('/api/admins', requireAuth, async (_req,res) => {
  const q=await pool.query('SELECT id,name,email,active,created_at FROM administrators ORDER BY name');
  res.json(q.rows);
});
app.post('/api/admins', requireAuth, async (req,res) => {
  const {name,email,password}=req.body;
  if (!name || !email || !password || String(password).length<12) return res.status(400).json({error:'Informe nome, e-mail e senha com pelo menos 12 caracteres.'});
  const hash=await bcrypt.hash(password,12);
  const q=await pool.query('INSERT INTO administrators (name,email,password_hash) VALUES ($1,$2,$3) RETURNING id',[name,String(email).toLowerCase(),hash]);
  await audit(req.session.admin.id,'create','administrator',q.rows[0].id,{email});
  res.status(201).json({id:q.rows[0].id});
});
app.patch('/api/admins/:id', requireAuth, async (req,res) => {
  if (Number(req.params.id)===Number(req.session.admin.id) && req.body.active===false) return res.status(400).json({error:'Você não pode desativar sua própria conta.'});
  await pool.query('UPDATE administrators SET active=$1,updated_at=NOW() WHERE id=$2',[!!req.body.active,Number(req.params.id)]);
  await audit(req.session.admin.id,'update','administrator',Number(req.params.id),{active:!!req.body.active});
  res.json({ok:true});
});
app.use(express.static(path.join(__dirname,'public')));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.use((err,_req,res,_next)=>{ console.error(err); res.status(500).json({error:'Erro interno do servidor.'}); });

const port=Number(process.env.PORT||10000);
initialize().then(()=>app.listen(port,'0.0.0.0',()=>console.log(`Kerber Financeiro ativo na porta ${port}`))).catch(err=>{console.error('Falha ao inicializar:',err);process.exit(1);});
