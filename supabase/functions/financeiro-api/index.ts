import { createClient } from "npm:@supabase/supabase-js@2.95.0";
import postgres from "npm:postgres@3.4.7";
import { agencyPayoutRates, calculatePayoutAmount, DEFAULT_PAYOUT_RATES } from "../_shared/payments.js";
import { canAdvanceInvoiceStatus, EDITABLE_INVOICE_STATUSES, normalizeInvoiceStatus } from "../_shared/invoices.js";

const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const DB_URL = Deno.env.get("SUPABASE_DB_URL")!;
const secretMap = Deno.env.get("SUPABASE_SECRET_KEYS");
const SECRET_KEY = secretMap ? JSON.parse(secretMap).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!PROJECT_URL || !DB_URL || !SECRET_KEY) throw new Error("Configuração Supabase incompleta.");

const authAdmin = createClient(PROJECT_URL, SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const db = postgres(DB_URL, { max: 1, prepare: false, ssl: "require", idle_timeout: 20, connect_timeout: 10 });

const allowedOrigins = new Set([
  "https://kerberimoveis.github.io",
  "https://onspunarilnyylvjxacs.supabase.co",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
]);
function isAllowedOrigin(origin: string) {
  return allowedOrigins.has(origin) || /^https:\/\/[a-z0-9-]+\.netlify\.app$/i.test(origin);
}
function cors(req: Request) {
  const origin = req.headers.get("origin") || "";
  const allow = isAllowedOrigin(origin) ? origin : "https://kerberimoveis.github.io";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
function saoPauloToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}
function validSignatureDate(value: unknown): value is string {
  return validDate(value) && value <= saoPauloToday();
}
function positiveId(value: unknown): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new HttpError(400, "Identificador inválido.");
  return n;
}
function numeric(value: unknown, label: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const n = Number(value);
  if (value === null || value === "" || value === undefined || !Number.isFinite(n) || n < min || n > max) {
    throw new HttpError(400, label + " inválido.");
  }
  return n;
}
async function authenticate(req: Request) {
  const header = req.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) throw new HttpError(401, "Sessão não encontrada. Entre novamente.");
  const { data, error } = await authAdmin.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "Sessão inválida ou expirada.");
  const rows = await db`
    SELECT id, auth_user_id, name, email
    FROM financeiro.administrators
    WHERE auth_user_id = ${data.user.id} AND active = TRUE
    LIMIT 1
  `;
  if (!rows.length) throw new HttpError(403, "Este usuário não está autorizado como administrador da Kerber.");
  return rows[0];
}
async function audit(tx: any, adminId: number, action: string, entityType: string, entityId: number | null = null, details: Record<string, unknown> = {}) {
  await tx`INSERT INTO financeiro.audit_log (administrator_id, action, entity_type, entity_id, details)
    VALUES (${adminId}, ${action}, ${entityType}, ${entityId}, ${JSON.stringify(details)}::jsonb)`;
}
async function handle(action: string, body: Record<string, any>, admin: any) {
  switch (action) {
    case "session":
      return { authenticated: true, administrator: { id: admin.id, name: admin.name, email: admin.email } };

    case "lookups": {
      const [brokerages, brokers, builders] = await Promise.all([
        db`SELECT id, name FROM financeiro.brokerages WHERE active ORDER BY name`,
        db`SELECT id, brokerage_id, name FROM financeiro.brokers WHERE active ORDER BY name`,
        db`SELECT id, name, default_commission_rate FROM financeiro.builders WHERE active ORDER BY name`,
      ]);
      return { brokerages, brokers, builders };
    }

    case "sales.list": {
      const rows = await db`
        SELECT s.*, br.name AS brokerage_name, b.name AS broker_name, ab.name AS agency_broker_name, bu.name AS builder_name,
          COALESCE((
            SELECT json_agg(json_build_object(
              'id', i.id, 'slot', i.invoice_slot, 'date', i.invoice_date,
              'number', i.invoice_number, 'gross', i.gross_amount, 'taxRate', i.tax_rate,
              'status', CASE
                WHEN i.paid
                  AND (s.broker_id IS NULL OR i.broker_paid_at IS NOT NULL)
                  AND i.manager_paid_at IS NOT NULL AND i.director_paid_at IS NOT NULL
                  AND (s.agency_broker_id IS NULL OR i.agency_paid_at IS NOT NULL)
                  THEN 'finalizado'
                WHEN i.paid THEN 'aguardando_repasse'
                WHEN i.status = 'aguardando_emissao' THEN 'pedido_recebido'
                WHEN i.status = 'nota_emitida' THEN 'aguardando_pagamento'
                ELSE i.status
              END,
              'net', CASE WHEN i.gross_amount IS NULL OR i.tax_rate IS NULL THEN NULL
                ELSE round(i.gross_amount * (1 - i.tax_rate / 100), 2) END,
              'receivedAt', i.received_at, 'paid', i.paid,
              'brokerPaidAt', i.broker_paid_at, 'managerPaidAt', i.manager_paid_at,
              'directorPaidAt', i.director_paid_at
            ) ORDER BY i.invoice_slot)
            FROM financeiro.invoices i WHERE i.sale_id = s.id
          ), '[]'::json) AS invoices
        FROM financeiro.sales s
        JOIN financeiro.brokerages br ON br.id = s.brokerage_id
        LEFT JOIN financeiro.brokers b ON b.id = s.broker_id
        LEFT JOIN financeiro.brokers ab ON ab.id = s.agency_broker_id
        LEFT JOIN financeiro.builders bu ON bu.id = s.builder_id
        ORDER BY s.signature_date DESC, s.id DESC
      `;
      return rows;
    }

    case "sales.create": {
      const x = body.sale || {};
      if (!validSignatureDate(x.signatureDate)) throw new HttpError(400, "A data de assinatura deve ser hoje ou anterior.");
      const brokerageId = positiveId(x.brokerageId);
      const brokerId = x.brokerId ? positiveId(x.brokerId) : null;
      const agencyBrokerId = x.agencyBrokerId ? positiveId(x.agencyBrokerId) : null;
      if (agencyBrokerId && !brokerId) throw new HttpError(400, "Selecione o corretor responsável antes de informar um agenciador.");
      if (agencyBrokerId && brokerId && agencyBrokerId === brokerId) throw new HttpError(400, "O agenciador deve ser diferente do corretor responsável.");
      const builderId = x.builderId ? positiveId(x.builderId) : null;
      const clientName = String(x.clientName || "").trim();
      const development = String(x.development || "").trim();
      if (!clientName || !development) throw new HttpError(400, "Cliente e empreendimento são obrigatórios.");
      const gvv = numeric(x.gvv, "VGV");
      const commissionRate = numeric(x.commissionRate, "Percentual de comissão", 0, 100);
      const expectedTaxRate = numeric(x.expectedTaxRate, "Imposto previsto", 0, 100);
      const override = x.grossCommissionOverride === "" || x.grossCommissionOverride == null
        ? null : numeric(x.grossCommissionOverride, "Comissão bruta manual");
      const validBrokerage = await db`SELECT id FROM financeiro.brokerages WHERE id = ${brokerageId} AND active`;
      if (!validBrokerage.length) throw new HttpError(400, "Imobiliária inválida ou inativa.");
      if (brokerId) {
        const validBroker = await db`SELECT id FROM financeiro.brokers WHERE id = ${brokerId} AND brokerage_id = ${brokerageId} AND active`;
        if (!validBroker.length) throw new HttpError(400, "O corretor selecionado não pertence à imobiliária informada.");
      }
      if (agencyBrokerId) {
        const validAgencyBroker = await db`SELECT id FROM financeiro.brokers WHERE id = ${agencyBrokerId} AND active`;
        if (!validAgencyBroker.length) throw new HttpError(400, "O agenciador selecionado é inválido ou está inativo.");
      }
      if (builderId) {
        const validBuilder = await db`SELECT id FROM financeiro.builders WHERE id = ${builderId} AND active`;
        if (!validBuilder.length) throw new HttpError(400, "Construtora inválida ou inativa.");
      }
      const result = await db.begin(async tx => {
        const inserted = await tx`
          INSERT INTO financeiro.sales
            (signature_date, brokerage_id, broker_id, agency_broker_id, client_name, builder_id, development,
             cef_signed, gvv, commission_rate, gross_commission_override, expected_tax_rate)
          VALUES
            (${x.signatureDate}, ${brokerageId}, ${brokerId}, ${agencyBrokerId}, ${clientName}, ${builderId},
             ${development}, FALSE, ${gvv}, ${commissionRate}, ${override}, ${expectedTaxRate})
          RETURNING id
        `;
        await tx`INSERT INTO financeiro.invoices (sale_id, invoice_slot, status)
          VALUES (${inserted[0].id}, 1, 'aguardando_pedido')
          ON CONFLICT (sale_id, invoice_slot) DO NOTHING`;
        await audit(tx, admin.id, "create", "sale", Number(inserted[0].id), { clientName });
        return inserted[0];
      });
      return { id: result.id };
    }

    case "sales.update": {
      const id = positiveId(body.saleId); const x = body.sale || {};
      if (!validSignatureDate(x.signatureDate)) throw new HttpError(400, "A data de assinatura deve ser hoje ou anterior.");
      const brokerageId = positiveId(x.brokerageId); const brokerId = x.brokerId ? positiveId(x.brokerId) : null; const agencyBrokerId = x.agencyBrokerId ? positiveId(x.agencyBrokerId) : null; if (agencyBrokerId && !brokerId) throw new HttpError(400, "Selecione o corretor responsável antes de informar um agenciador."); if (agencyBrokerId && brokerId && agencyBrokerId === brokerId) throw new HttpError(400, "O agenciador deve ser diferente do corretor responsável."); const builderId = x.builderId ? positiveId(x.builderId) : null;
      const clientName = String(x.clientName || "").trim(); const development = String(x.development || "").trim();
      if (!clientName || !development) throw new HttpError(400, "Cliente e empreendimento são obrigatórios.");
      const gvv = numeric(x.gvv, "VGV"); const commissionRate = numeric(x.commissionRate, "Percentual de comissão", 0, 100); const expectedTaxRate = numeric(x.expectedTaxRate, "Imposto previsto", 0, 100);
      const override = x.grossCommissionOverride === "" || x.grossCommissionOverride == null ? null : numeric(x.grossCommissionOverride, "Comissão bruta manual");
      if (!(await db`SELECT id FROM financeiro.brokerages WHERE id = ${brokerageId} AND active`).length) throw new HttpError(400, "Imobiliária inválida ou inativa.");
      if (brokerId && !(await db`SELECT id FROM financeiro.brokers WHERE id = ${brokerId} AND brokerage_id = ${brokerageId} AND active`).length) throw new HttpError(400, "O corretor selecionado não pertence à imobiliária informada.");
      if (agencyBrokerId && !(await db`SELECT id FROM financeiro.brokers WHERE id = ${agencyBrokerId} AND active`).length) throw new HttpError(400, "O agenciador selecionado é inválido ou está inativo.");
      if (builderId && !(await db`SELECT id FROM financeiro.builders WHERE id = ${builderId} AND active`).length) throw new HttpError(400, "Construtora inválida ou inativa.");
      await db.begin(async tx => {
        const currentRows = await tx`SELECT brokerage_id, broker_id, agency_broker_id FROM financeiro.sales WHERE id = ${id} FOR UPDATE`;
        if (!currentRows.length) throw new HttpError(404, "Venda não encontrada.");
        const current = currentRows[0];
        const nullableId = (value: unknown) => value == null ? null : Number(value);
        const beneficiaryChanged =
          Number(current.brokerage_id) !== brokerageId ||
          nullableId(current.broker_id) !== brokerId ||
          nullableId(current.agency_broker_id) !== agencyBrokerId;
        if (beneficiaryChanged) {
          const paidInvoices = await tx`SELECT id FROM financeiro.invoices
            WHERE sale_id = ${id} AND (
              paid OR broker_paid_at IS NOT NULL OR manager_paid_at IS NOT NULL OR director_paid_at IS NOT NULL
            ) LIMIT 1`;
          const linkedAdvances = await tx`SELECT a.id FROM financeiro.advances a
            JOIN financeiro.invoices i ON i.id = a.invoice_id
            WHERE i.sale_id = ${id} LIMIT 1`;
          if (paidInvoices.length || linkedAdvances.length) {
            throw new HttpError(409, "Não é possível trocar a imobiliária, corretor ou agenciador após o início do histórico financeiro desta venda.");
          }
        }
        await tx`UPDATE financeiro.sales
          SET signature_date = ${x.signatureDate}, brokerage_id = ${brokerageId},
              broker_id = ${brokerId}, agency_broker_id = ${agencyBrokerId},
              client_name = ${clientName}, builder_id = ${builderId}, development = ${development},
              gvv = ${gvv}, commission_rate = ${commissionRate},
              gross_commission_override = ${override}, expected_tax_rate = ${expectedTaxRate},
              updated_at = NOW()
          WHERE id = ${id}`;
        await audit(tx, admin.id, "update", "sale", id, { signatureDate: x.signatureDate, brokerageId, brokerId, agencyBrokerId, clientName, builderId, development, gvv, commissionRate, grossCommissionOverride: override, expectedTaxRate });
      }); return { ok: true, id };
    }

    case "sales.delete": {
      const id = positiveId(body.saleId);
      const password = String(body.password || "");
      if (!password || password.length > 256) throw new HttpError(400, "Informe a senha do administrador.");
      const { data: verified, error: passwordError } = await authAdmin.auth.signInWithPassword({
        email: admin.email,
        password,
      });
      if (passwordError || !verified.user || verified.user.id !== admin.auth_user_id) {
        throw new HttpError(403, "Senha do administrador incorreta.");
      }
      const result = await db.begin(async tx => {
        const rows = await tx`SELECT id, client_name, signature_date FROM financeiro.sales WHERE id = ${id} FOR UPDATE`;
        if (!rows.length) throw new HttpError(404, "Venda não encontrada.");
        const sale = rows[0];
        const invoices = await tx`SELECT id, invoice_slot, paid FROM financeiro.invoices WHERE sale_id = ${id} ORDER BY invoice_slot FOR UPDATE`;
        const invoiceIds = invoices.map((invoice: any) => Number(invoice.id));

        // MODO DE TESTES TEMPORÁRIO: a exclusão remove também os adiantamentos,
        // descontos e dados de repasse armazenados nas notas vinculadas.
        // Reabilitar a proteção quando o usuário encerrar os testes.
        let deletedDeductions: any[] = [];
        let deletedAdvances: any[] = [];
        if (invoiceIds.length) {
          deletedDeductions = await tx`DELETE FROM financeiro.advance_deductions
            WHERE invoice_id = ANY(${invoiceIds})
               OR advance_id IN (SELECT id FROM financeiro.advances WHERE invoice_id = ANY(${invoiceIds}))
            RETURNING id`;
          deletedAdvances = await tx`DELETE FROM financeiro.advances
            WHERE invoice_id = ANY(${invoiceIds}) RETURNING id`;
        }

        await tx`DELETE FROM financeiro.invoices WHERE sale_id = ${id}`;
        await tx`DELETE FROM financeiro.sales WHERE id = ${id}`;
        await audit(tx, admin.id, "delete", "sale", id, {
          clientName: sale.client_name,
          signatureDate: sale.signature_date,
          temporaryTestMode: true,
          deletedInvoices: invoices.map((invoice: any) => ({ id: invoice.id, slot: invoice.invoice_slot, paid: invoice.paid })),
          deletedAdvances: deletedAdvances.length,
          deletedAdvanceDeductions: deletedDeductions.length,
        });
        return {
          id,
          deletedInvoices: invoices.length,
          deletedAdvances: deletedAdvances.length,
          deletedAdvanceDeductions: deletedDeductions.length,
        };
      });
      return { ok: true, ...result };
    }

    case "sales.setCefSigned": {
      const id = positiveId(body.saleId); const cefSigned = body.cefSigned === true;
      const result = await db.begin(async tx => {
        const rows = await tx`UPDATE financeiro.sales SET cef_signed = ${cefSigned}, updated_at = NOW() WHERE id = ${id} AND cef_signed IS DISTINCT FROM ${cefSigned} RETURNING id`;
        if (!rows.length) { const exists = await tx`SELECT id FROM financeiro.sales WHERE id = ${id}`; if (!exists.length) throw new HttpError(404, "Venda não encontrada."); return { id, unchanged: true }; }
        await audit(tx, admin.id, "update", "sale", id, { cefSigned }); return { id, unchanged: false };
      }); return { ok: true, ...result };
    }

    case "invoices.create": {
      const saleId = positiveId(body.saleId);
      const slot = Number(body.slot);
      if (![1, 2].includes(slot)) throw new HttpError(400, "Posição da nota inválida.");
      const sale = await db`SELECT id FROM financeiro.sales WHERE id = ${saleId}`;
      if (!sale.length) throw new HttpError(404, "Venda não encontrada.");
      try {
        const result = await db.begin(async tx => {
          const inserted = await tx`
            INSERT INTO financeiro.invoices (sale_id, invoice_slot, status)
            VALUES (${saleId}, ${slot}, 'aguardando_pedido') RETURNING id
          `;
          await audit(tx, admin.id, "create", "invoice", Number(inserted[0].id), { saleId, slot });
          return inserted[0];
        });
        return { id: result.id };
      } catch (error) {
        if ((error as any)?.code === "23505") throw new HttpError(409, "Esta posição de nota já foi cadastrada para a venda.");
        throw error;
      }
    }

    case "invoices.update": {
      const id = positiveId(body.invoiceId);
      const x = body.invoice || {};
      const status = normalizeInvoiceStatus(x.status);
      const date = x.date || null;
      const number = String(x.number || "").trim() || null;
      if (number && !/^\d+$/.test(number)) throw new HttpError(400, "O número da nota deve conter somente dígitos.");
      const gross = x.gross === "" || x.gross == null ? null : numeric(x.gross, "Valor da nota");
      const tax = x.taxRate === "" || x.taxRate == null ? null : numeric(x.taxRate, "Imposto da nota", 0, 100);
      if (!EDITABLE_INVOICE_STATUSES.includes(status)) throw new HttpError(400, "Status inválido.");
      if (date && !validDate(date)) throw new HttpError(400, "Data da nota inválida.");
      if (status === "aguardando_pagamento" && (!date || !number || gross === null || tax === null)) {
        throw new HttpError(400, "Para registrar a nota emitida, informe data, número, valor e imposto.");
      }
      await db.begin(async tx => {
        const currentRows = await tx`SELECT id, sale_id, status, paid, invoice_slot FROM financeiro.invoices WHERE id = ${id} FOR UPDATE`;
        if (!currentRows.length) throw new HttpError(404, "Nota não encontrada.");
        const current = currentRows[0];
        if (current.paid) throw new HttpError(409, "Uma nota paga não pode ser alterada.");
        if (!canAdvanceInvoiceStatus(current.status, status)) {
          throw new HttpError(400, "Não é permitido voltar etapas no fluxo da nota.");
        }
        await tx`UPDATE financeiro.invoices
          SET invoice_date = ${date}, invoice_number = ${number}, gross_amount = ${gross},
              tax_rate = ${tax}, status = ${status}, updated_at = NOW()
          WHERE id = ${id}`;
        await audit(tx, admin.id, "update", "invoice", id, {
          saleId: Number(current.sale_id), status, date, number, gross, taxRate: tax,
        });
      });
      return { ok: true, status };
    }

    case "invoices.delete": {
      const id = positiveId(body.invoiceId);
      await db.begin(async tx => {
        const rows = await tx`SELECT id, sale_id, invoice_slot, paid FROM financeiro.invoices WHERE id = ${id} FOR UPDATE`;
        if (!rows.length) throw new HttpError(404, "Nota não encontrada.");
        const current = rows[0];
        if (Number(current.invoice_slot) !== 2) throw new HttpError(400, "Somente a Nota Nº 2 pode ser excluída.");
        if (current.paid) throw new HttpError(409, "Uma nota recebida não pode ser excluída.");
        const linkedAdvances = await tx`SELECT id FROM financeiro.advances WHERE invoice_id = ${id} LIMIT 1`;
        const linkedDeductions = await tx`SELECT id FROM financeiro.advance_deductions WHERE invoice_id = ${id} LIMIT 1`;
        if (linkedAdvances.length || linkedDeductions.length) {
          throw new HttpError(409, "Esta nota possui adiantamento ou desconto vinculado e não pode ser excluída.");
        }
        await tx`DELETE FROM financeiro.invoices WHERE id = ${id}`;
        await audit(tx, admin.id, "delete", "invoice", id, {
          saleId: Number(current.sale_id), slot: Number(current.invoice_slot),
        });
      });
      return { ok: true, id };
    }

    case "invoices.markPaid": {
      const id = positiveId(body.invoiceId);
      const receivedAt = body.receivedAt;
      if (!validDate(receivedAt)) throw new HttpError(400, "Informe uma data de recebimento válida.");
      const result = await db.begin(async tx => {
        const invoiceRows = await tx`SELECT i.id, s.agency_broker_id FROM financeiro.invoices i
          JOIN financeiro.sales s ON s.id = i.sale_id WHERE i.id = ${id} FOR UPDATE OF i`;
        if (!invoiceRows.length) throw new HttpError(404, "Nota não encontrada.");
        const agencyBrokerId = invoiceRows[0].agency_broker_id;
        const hasAgencyBroker = agencyBrokerId !== null && agencyBrokerId !== undefined;
        const agencyRates = hasAgencyBroker ? agencyPayoutRates() : null;
        const payoutRows = await tx`SELECT setting_key, setting_value FROM financeiro.system_settings
          WHERE setting_key IN ('broker_payout_rate', 'manager_payout_rate', 'director_payout_rate')`;
        const rates: Record<string, number> = { ...DEFAULT_PAYOUT_RATES };
        for (const row of payoutRows) {
          const key = String(row.setting_key).replace("_payout_rate", "");
          if (key in rates) rates[key] = numeric(row.setting_value, "Percentual padrão de repasse", 0, 100);
        }
        const updated = await tx`
          UPDATE financeiro.invoices
          SET paid = TRUE, status = 'paga', received_at = ${receivedAt},
              broker_payout_rate = COALESCE(broker_payout_rate, ${agencyRates?.broker ?? rates.broker}),
              agency_payout_rate = CASE WHEN ${hasAgencyBroker} THEN COALESCE(agency_payout_rate, ${agencyRates?.agency ?? null}) ELSE NULL END,
              manager_payout_rate = COALESCE(manager_payout_rate, ${rates.manager}),
              director_payout_rate = COALESCE(director_payout_rate, ${rates.director}),
              updated_at = NOW()
          WHERE id = ${id} AND paid = FALSE AND status = 'aguardando_pagamento'
            AND invoice_date IS NOT NULL AND invoice_number IS NOT NULL
            AND gross_amount IS NOT NULL AND tax_rate IS NOT NULL
          RETURNING id, sale_id
        `;
        if (!updated.length) throw new HttpError(409, "Nota não encontrada, já paga ou ainda sem os dados completos de emissão.");
        await audit(tx, admin.id, "mark_paid", "invoice", id, {
          saleId: Number(updated[0].sale_id), receivedAt,
        });
        return updated[0];
      });
      return { ok: true, id: result.id };
    }

    case "advances.list": {
      const [people, advances, invoices, settingRows] = await Promise.all([
        db`SELECT p.id,p.role,COALESCE(p.brokerage_id,pb.brokerage_id) AS brokerage_id,p.broker_id,p.name,br.name AS brokerage_name
          FROM financeiro.payout_people p
          LEFT JOIN financeiro.brokers pb ON pb.id=p.broker_id
          LEFT JOIN financeiro.brokerages br ON br.id=COALESCE(p.brokerage_id,pb.brokerage_id)
          ORDER BY p.role,br.name,p.name`,
        db`SELECT a.*, p.name AS person_name,p.role,p.brokerage_id,b.name AS brokerage_name,
          i.invoice_number,s.client_name,i.invoice_date,
          coalesce((SELECT sum(d.amount) FROM financeiro.advance_deductions d WHERE d.advance_id=a.id),0) AS deducted,
          greatest(0,a.total-coalesce((SELECT sum(d.amount) FROM financeiro.advance_deductions d WHERE d.advance_id=a.id),0)) AS balance
          FROM financeiro.advances a JOIN financeiro.payout_people p ON p.id=a.person_id
          LEFT JOIN financeiro.brokers pb ON pb.id=p.broker_id
          LEFT JOIN financeiro.brokerages b ON b.id=COALESCE(p.brokerage_id,pb.brokerage_id)
          LEFT JOIN financeiro.invoices i ON i.id=a.invoice_id
          LEFT JOIN financeiro.sales s ON s.id=i.sale_id ORDER BY a.created_at DESC,a.id DESC`,
        db`SELECT i.id,i.invoice_number,i.gross_amount,i.tax_rate,i.paid,i.broker_paid_at,i.agency_paid_at,i.manager_paid_at,i.director_paid_at,
            i.broker_payout_rate,i.agency_payout_rate,i.manager_payout_rate,i.director_payout_rate,
            s.client_name,s.broker_id,s.agency_broker_id,s.brokerage_id
          FROM financeiro.invoices i JOIN financeiro.sales s ON s.id=i.sale_id
          WHERE i.invoice_number IS NOT NULL AND ((NOT i.paid AND i.status IN ('aguardando_pagamento','nota_emitida'))
            OR (i.paid AND (i.broker_paid_at IS NULL AND s.broker_id IS NOT NULL OR i.agency_paid_at IS NULL AND s.agency_broker_id IS NOT NULL OR i.manager_paid_at IS NULL OR i.director_paid_at IS NULL))) ORDER BY i.id DESC`,
        db`SELECT setting_key,setting_value FROM financeiro.system_settings WHERE setting_key IN ('broker_payout_rate','manager_payout_rate','director_payout_rate')`
      ]);
      const rates: Record<string, number> = {...DEFAULT_PAYOUT_RATES};
      for (const row of settingRows) {
        const key=String(row.setting_key).replace("_payout_rate","");
        if(key in rates) rates[key]=numeric(row.setting_value,"Percentual padrão de repasse",0,100);
      }
      return {people,advances,invoices,rates};
    }
    case "advances.rename": {
      const id=positiveId(body.personId), name=String(body.name||"").trim();
      if(!name||name.length>160) throw new HttpError(400,"Nome inválido.");
      await db.begin(async tx=>{
        const q=await tx`UPDATE financeiro.payout_people SET name=${name} WHERE id=${id} AND role IN ('manager','director') RETURNING id`;
        if(!q.length) throw new HttpError(404,"Responsável não encontrado.");
        await audit(tx,admin.id,"update","payout_person",id,{name});
      }); return {ok:true};
    }
    case "advances.create": {
      const personId=positiveId(body.personId), invoiceId=body.invoiceId?positiveId(body.invoiceId):null;
      const principal=numeric(body.principal,"Valor",0.01,9999999999), rate=numeric(body.rate,"Juros",0,100);
      const total=Math.round((principal*(1+rate/100)+Number.EPSILON)*100)/100;
      const note=String(body.note||"").slice(0,500);
      const id=await db.begin(async tx=>{
        const p=await tx`SELECT * FROM financeiro.payout_people WHERE id=${personId} FOR UPDATE`;
        if(!p.length) throw new HttpError(404,"Beneficiário não encontrado.");
        if(invoiceId){
          const inv=await tx`SELECT i.id,i.gross_amount,i.tax_rate,i.paid,i.broker_paid_at,i.agency_paid_at,i.manager_paid_at,i.director_paid_at,i.broker_payout_rate,i.agency_payout_rate,i.manager_payout_rate,i.director_payout_rate,s.broker_id,s.agency_broker_id,s.brokerage_id FROM financeiro.invoices i JOIN financeiro.sales s ON s.id=i.sale_id WHERE i.id=${invoiceId} AND i.invoice_number IS NOT NULL AND ((NOT i.paid AND i.status IN ('aguardando_pagamento','nota_emitida')) OR (i.paid AND (i.broker_paid_at IS NULL AND s.broker_id IS NOT NULL OR i.agency_paid_at IS NULL AND s.agency_broker_id IS NOT NULL OR i.manager_paid_at IS NULL OR i.director_paid_at IS NULL))) FOR UPDATE OF i`;
          if(!inv.length) throw new HttpError(409,"A nota não está disponível para adiantamento.");
          const current=inv[0];
          const isBroker=p[0].role==="broker"&&(Number(p[0].broker_id)===Number(current.broker_id)||Number(p[0].broker_id)===Number(current.agency_broker_id));
          const isManager=p[0].role==="manager"&&Number(p[0].brokerage_id)===Number(current.brokerage_id);
          const isDirector=p[0].role==="director";
          if(!isBroker&&!isManager&&!isDirector) throw new HttpError(400,"Beneficiário incompatível com a nota.");
          const recipient = isDirector ? "director" : isManager ? "manager" : Number(p[0].broker_id)===Number(current.agency_broker_id)&&current.agency_broker_id!=null ? "agency" : "broker";
          if(current[recipient+"_paid_at"]) throw new HttpError(409,"O repasse deste beneficiário já foi realizado.");
          if(current.gross_amount==null||current.tax_rate==null) throw new HttpError(409,"A nota está sem valor ou imposto válidos.");
          const settingRows=await tx`SELECT setting_key,setting_value FROM financeiro.system_settings WHERE setting_key IN ('broker_payout_rate','manager_payout_rate','director_payout_rate')`;
          const rates:Record<string,number>={...DEFAULT_PAYOUT_RATES};
          for(const row of settingRows){const key=String(row.setting_key).replace("_payout_rate","");if(key in rates)rates[key]=numeric(row.setting_value,"Percentual de repasse",0,100);}
          const defaultRate=p[0].role==="manager"?rates.manager:p[0].role==="director"?rates.director:(Number(p[0].broker_id)===Number(current.agency_broker_id)&&current.agency_broker_id!=null?agencyPayoutRates().agency:(current.agency_broker_id?agencyPayoutRates().broker:rates.broker));
          const rate=current[recipient+"_payout_rate"]==null?defaultRate:Number(current[recipient+"_payout_rate"]);
          const net=Math.round((Number(current.gross_amount)*(1-Number(current.tax_rate)/100)+Number.EPSILON)*100)/100;
          const share=calculatePayoutAmount(net,rate);
          // Serializa adiantamentos por nota (a nota já está bloqueada com FOR UPDATE)
          // e considera todos os lançamentos anteriores do mesmo beneficiário.
          const priorRows=await tx`SELECT COALESCE(SUM(principal),0) AS total FROM financeiro.advances WHERE invoice_id=${invoiceId} AND person_id=${personId}`;
          const alreadyGranted=Number(priorRows[0]?.total||0);
          const available=Math.max(0,Math.round((share-alreadyGranted+Number.EPSILON)*100)/100);
          if(principal>available) throw new HttpError(400,"O adiantamento excede o saldo disponível da comissão deste beneficiário nesta nota. Participação: R$ "+share.toFixed(2)+"; já adiantado: R$ "+alreadyGranted.toFixed(2)+"; disponível: R$ "+available.toFixed(2)+".");
        }
        const q=await tx`INSERT INTO financeiro.advances(person_id,invoice_id,principal,interest_rate,total,note,created_by) VALUES(${personId},${invoiceId},${principal},${rate},${total},${note},${admin.id}) RETURNING id`;
        await audit(tx,admin.id,"create","advance",Number(q[0].id),{personId,invoiceId,principal,rate,total});return q[0].id;
      });return {ok:true,id};
    }

    case "payments.list": {
      const [settingRows, paymentRows] = await Promise.all([
        db`SELECT setting_key, setting_value FROM financeiro.system_settings
          WHERE setting_key IN ('broker_payout_rate', 'manager_payout_rate', 'director_payout_rate')`,
        db`SELECT i.id AS invoice_id, i.invoice_slot, i.invoice_number, i.invoice_date, i.received_at,
            i.gross_amount, i.tax_rate,
            round(i.gross_amount * (1 - i.tax_rate / 100), 2) AS net_amount,
            i.broker_payout_rate, i.manager_payout_rate, i.director_payout_rate,
            i.broker_payout_amount, i.manager_payout_amount, i.director_payout_amount,
            i.broker_paid_at, i.agency_paid_at, i.manager_paid_at, i.director_paid_at,
            i.agency_payout_rate, i.agency_payout_amount,
            s.id AS sale_id, s.broker_id, s.agency_broker_id, s.brokerage_id, s.client_name, s.development, br.name AS brokerage_name,
            b.name AS broker_name, ab.name AS agency_broker_name,
            manager.name AS manager_name, director.name AS director_name
          FROM financeiro.invoices i
          JOIN financeiro.sales s ON s.id = i.sale_id
          JOIN financeiro.brokerages br ON br.id = s.brokerage_id
          LEFT JOIN financeiro.brokers b ON b.id = s.broker_id
          LEFT JOIN financeiro.brokers ab ON ab.id = s.agency_broker_id
          LEFT JOIN financeiro.payout_people manager ON manager.role = 'manager' AND manager.brokerage_id = s.brokerage_id
          LEFT JOIN financeiro.payout_people director ON director.role = 'director' AND director.brokerage_id IS NULL
          WHERE i.paid = TRUE
          ORDER BY i.received_at DESC, i.id DESC`,
      ]);
      const rates: Record<string, number> = { ...DEFAULT_PAYOUT_RATES };
      for (const row of settingRows) {
        const key = String(row.setting_key).replace("_payout_rate", "");
        if (key in rates) rates[key] = numeric(row.setting_value, "Percentual padrão de repasse", 0, 100);
      }
      const draftRows = await db`SELECT setting_key, setting_value FROM financeiro.system_settings WHERE setting_key LIKE 'payout_draft:%'`;
      const drafts = Object.fromEntries(draftRows.map((d: any) => [d.setting_key, d.setting_value]));
      const payments = paymentRows.map((row: any) => ({
        payoutDrafts: Object.fromEntries(["broker","agency","manager","director"].map(role => [role, drafts["payout_draft:"+row.invoice_id+":"+role] ?? null])),
        ...row,
        brokerPayoutRate: row.broker_payout_rate ?? (row.agency_broker_id ? agencyPayoutRates().broker : rates.broker),
        agencyPayoutRate: row.agency_payout_rate ?? (row.agency_broker_id ? agencyPayoutRates().agency : null),
        agencyPayoutAmount: row.agency_payout_amount,
        managerPayoutRate: row.manager_payout_rate ?? rates.manager,
        directorPayoutRate: row.director_payout_rate ?? rates.director,
      }));
      return { payments };
    }

    case "payments.applyAdvance": {
      const id=positiveId(body.invoiceId), recipient=String(body.recipient||"");
      if(!["broker","agency","manager","director"].includes(recipient)) throw new HttpError(400,"Destinatário inválido.");
      const rate=numeric(body.rate,"Percentual",0,100), requested=numeric(body.deductionAmount,"Desconto",0,1000000000);
      if(Math.abs(requested*100-Math.round(requested*100))>0.000001) throw new HttpError(400,"Informe o desconto em centavos.");
      const key="payout_draft:"+id+":"+recipient;
      await db.begin(async tx=>{
        const rows=await tx`SELECT i.*,s.broker_id,s.agency_broker_id,s.brokerage_id FROM financeiro.invoices i JOIN financeiro.sales s ON s.id=i.sale_id WHERE i.id=${id} FOR UPDATE OF i`;
        const i=rows[0];
        if(!i||!i.paid||i[recipient+"_paid_at"]) throw new HttpError(409,"Repasse indisponível.");
        const existing=await tx`SELECT setting_key FROM financeiro.system_settings WHERE setting_key=${key}`;
        if(existing.length) throw new HttpError(409,"Desconto já aplicado. Cancele antes de alterar.");
        const people=recipient==="broker"?await tx`SELECT id FROM financeiro.payout_people WHERE role='broker' AND broker_id=${i.broker_id}`
          :recipient==="agency"?await tx`SELECT id FROM financeiro.payout_people WHERE role='broker' AND broker_id=${i.agency_broker_id}`
          :recipient==="manager"?await tx`SELECT id FROM financeiro.payout_people WHERE role='manager' AND brokerage_id=${i.brokerage_id}`
          :await tx`SELECT id FROM financeiro.payout_people WHERE role='director' AND brokerage_id IS NULL`;
        if(!people.length) throw new HttpError(409,"Responsável não cadastrado.");
        await tx`SELECT id FROM financeiro.payout_people WHERE id=${people[0].id} FOR UPDATE`;
        const advances=await tx`SELECT a.id,a.total-coalesce((SELECT sum(d.amount) FROM financeiro.advance_deductions d WHERE d.advance_id=a.id),0) AS balance FROM financeiro.advances a WHERE a.person_id=${people[0].id} ORDER BY a.id FOR UPDATE OF a`;
        const net=Math.round(Number(i.gross_amount)*(1-Number(i.tax_rate)/100)*100)/100;
        const gross=calculatePayoutAmount(net,rate);
        const available=advances.reduce((sum,a)=>sum+Math.max(0,Number(a.balance)),0);
        if(requested<=0||requested>Math.min(gross,available)+0.000001) throw new HttpError(400,"Desconto superior ao saldo disponível ou inválido.");
        let left=Math.round(requested*100); const deductions=[];
        for(const a of advances){
          const cents=Math.min(left,Math.max(0,Math.round(Number(a.balance)*100)));
          if(!cents)continue;
          await tx`INSERT INTO financeiro.advance_deductions(advance_id,invoice_id,amount) VALUES(${a.id},${id},${cents/100})`;
          deductions.push({advanceId:Number(a.id),amount:cents/100});left-=cents;
        }
        const value={rate,deductionAmount:requested,deductions,applied:true};
        await tx`INSERT INTO financeiro.system_settings (setting_key,setting_value,description,updated_by,updated_at) VALUES (${key},${JSON.stringify(value)}::jsonb,'Desconto de repasse aplicado',${admin.id},NOW()) ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_by=EXCLUDED.updated_by,updated_at=NOW()`;
        await audit(tx,admin.id,"apply_advance","invoice_payout",id,{recipient,rate,requested,deductions});
      });
      return {ok:true};
    }
    case "payments.cancelAdvance": {
      const id=positiveId(body.invoiceId), recipient=String(body.recipient||"");
      if(!["broker","agency","manager","director"].includes(recipient)) throw new HttpError(400,"Destinatário inválido.");
      const key="payout_draft:"+id+":"+recipient;
      await db.begin(async tx=>{
        const rows=await tx`SELECT * FROM financeiro.invoices WHERE id=${id} FOR UPDATE`;
        if(!rows.length||rows[0][recipient+"_paid_at"]) throw new HttpError(409,"Repasse já pago ou indisponível.");
        const drafts=await tx`SELECT setting_value FROM financeiro.system_settings WHERE setting_key=${key}`;
        const draft=drafts[0]?.setting_value;
        if(!draft?.applied) throw new HttpError(409,"Desconto não encontrado.");
        for(const d of draft.deductions||[]){
          await tx`DELETE FROM financeiro.advance_deductions WHERE invoice_id=${id} AND advance_id=${Number(d.advanceId)} AND amount=${Number(d.amount)}`;
        }
        await tx`DELETE FROM financeiro.system_settings WHERE setting_key=${key}`;
        await audit(tx,admin.id,"cancel_advance","invoice_payout",id,{recipient,deductions:draft.deductions});
      });
      return {ok:true};
    }

    case "payments.markPayout": {
      const id = positiveId(body.invoiceId);
      const recipient = String(body.recipient || "");
      const allowedRecipients = ["broker", "agency", "manager", "director"];
      if (!allowedRecipients.includes(recipient)) throw new HttpError(400, "Destinatário de repasse inválido.");
      const rate = numeric(body.rate, "Percentual de repasse", 0, 100);
      const result = await db.begin(async tx => {
        const invoice = await tx`
          SELECT i.id, i.sale_id, i.paid, i.gross_amount, i.tax_rate, s.broker_id, s.agency_broker_id, s.brokerage_id
          FROM financeiro.invoices i JOIN financeiro.sales s ON s.id = i.sale_id
          WHERE i.id = ${id} FOR UPDATE OF i
        `;
        if (!invoice.length) throw new HttpError(404, "Nota não encontrada.");
        const current = invoice[0];
        if (!current.paid) throw new HttpError(409, "O repasse só pode ser registrado após o recebimento da nota.");
        if (recipient === "broker" && !current.broker_id) throw new HttpError(409, "Esta venda não tem corretor cadastrado para receber o repasse.");
        if (recipient === "agency" && !current.agency_broker_id) throw new HttpError(409, "Esta venda não tem agenciador cadastrado para receber o repasse.");
        if (current.gross_amount == null || current.tax_rate == null) throw new HttpError(409, "A nota recebida está sem valor ou imposto válidos.");
        const netAmount = Math.round((
          Number(current.gross_amount) * (1 - Number(current.tax_rate) / 100) + Number.EPSILON
        ) * 100) / 100;
        const amount = calculatePayoutAmount(netAmount, rate);
        const person=recipient==="broker"
          ? await tx`SELECT id FROM financeiro.payout_people WHERE role='broker' AND broker_id=${current.broker_id}`
          : recipient==="agency"
          ? await tx`SELECT id FROM financeiro.payout_people WHERE role='broker' AND broker_id=${current.agency_broker_id}`
          : recipient==="manager"
          ? await tx`SELECT id FROM financeiro.payout_people WHERE role='manager' AND brokerage_id=${current.brokerage_id}`
          : await tx`SELECT id FROM financeiro.payout_people WHERE role='director' AND brokerage_id IS NULL`;
        if(!person.length) throw new HttpError(409,"Responsável não cadastrado.");
        await tx`SELECT id FROM financeiro.payout_people WHERE id=${person[0].id} FOR UPDATE`;
        const draftRows=await tx`SELECT setting_value FROM financeiro.system_settings WHERE setting_key=${"payout_draft:"+id+":"+recipient}`;
        const applied=draftRows[0]?.setting_value;
        if(applied?.applied && Number(applied.rate)!==rate) throw new HttpError(409,"Cancele o desconto antes de alterar o percentual.");
        const deferred=new Set(Array.isArray(body.deferAdvanceIds)?body.deferAdvanceIds.map(Number):[]);
        const outstanding=await tx`SELECT a.id,a.total-coalesce((SELECT sum(d.amount) FROM financeiro.advance_deductions d WHERE d.advance_id=a.id),0) AS balance FROM financeiro.advances a WHERE a.person_id=${person[0].id} ORDER BY a.id FOR UPDATE OF a`;
        const available=outstanding.filter(a=>!deferred.has(Number(a.id))).reduce((sum,a)=>sum+Math.max(0,Number(a.balance)),0);
        const limit=Math.round(Math.min(amount,available)*100)/100;
        const requested=applied?.applied?0:(body.deductionAmount==null?0:numeric(body.deductionAmount,"Valor do desconto",0,limit));
        if(Math.abs(requested*100-Math.round(requested*100))>0.000001) throw new HttpError(400,"Informe o desconto em centavos.");
        let remaining=amount, toDeduct=Math.round(requested*100)/100; const deductions=[];
        for(const a of outstanding){
          if(deferred.has(Number(a.id))||toDeduct<=0) continue;
          const value=Math.round(Math.min(Number(a.balance),toDeduct)*100)/100;
          if(value<=0)continue;
          await tx`INSERT INTO financeiro.advance_deductions(advance_id,invoice_id,amount) VALUES(${a.id},${id},${value})`;
          remaining=Math.round((remaining-value)*100)/100;toDeduct=Math.round((toDeduct-value)*100)/100;deductions.push({advanceId:a.id,amount:value});
        }
        if(applied?.applied){remaining=Math.round((amount-Number(applied.deductionAmount))*100)/100; deductions.push(...(applied.deductions||[]));}
        const payable=remaining;
        let updated;
        if (recipient === "broker") {
          updated = await tx`UPDATE financeiro.invoices
            SET broker_payout_rate = ${rate}, broker_payout_amount = ${payable}, broker_paid_at = NOW(), updated_at = NOW()
            WHERE id = ${id} AND broker_paid_at IS NULL RETURNING broker_paid_at`;
        } else if (recipient === "agency") {
          updated = await tx`UPDATE financeiro.invoices
            SET agency_payout_rate = ${rate}, agency_payout_amount = ${payable}, agency_paid_at = NOW(), updated_at = NOW()
            WHERE id = ${id} AND agency_paid_at IS NULL RETURNING agency_paid_at`;
        } else if (recipient === "manager") {
          updated = await tx`UPDATE financeiro.invoices
            SET manager_payout_rate = ${rate}, manager_payout_amount = ${payable}, manager_paid_at = NOW(), updated_at = NOW()
            WHERE id = ${id} AND manager_paid_at IS NULL RETURNING manager_paid_at`;
        } else {
          updated = await tx`UPDATE financeiro.invoices
            SET director_payout_rate = ${rate}, director_payout_amount = ${payable}, director_paid_at = NOW(), updated_at = NOW()
            WHERE id = ${id} AND director_paid_at IS NULL RETURNING director_paid_at`;
        }
        if (!updated.length) throw new HttpError(409, "Este repasse já foi confirmado.");
        await tx`DELETE FROM financeiro.system_settings WHERE setting_key=${"payout_draft:"+id+":"+recipient}`;
        await audit(tx, admin.id, "mark_paid", "invoice_payout", id, {
          saleId: Number(current.sale_id), recipient, rate, amount, payable, deductions,
        });
        return { recipient, rate, amount, payable, deductions };
      });
      return { ok: true, ...result };
    }

    case "receipts.upload": {
      const kind=String(body.kind||""), id=positiveId(body.id), recipient=String(body.recipient||"");
      if(kind!=="advance"&&kind!=="payment") throw new HttpError(400,"Tipo inválido.");
      if(kind==="payment"&&!["broker","agency","manager","director"].includes(recipient)) throw new HttpError(400,"Destinatário inválido.");
      const mime=String(body.mime||""), name=String(body.name||"").slice(0,180), data=String(body.data||"");
      if(!["application/pdf","image/jpeg","image/png","image/webp"].includes(mime)||!name||data.length>7000000||!data) throw new HttpError(400,"Envie PDF, JPG, PNG ou WebP de até 5 MB.");
      const exists=kind==="advance"?await db`SELECT id FROM financeiro.advances WHERE id=${id}`:await db`SELECT id FROM financeiro.invoices WHERE id=${id} AND paid`;
      if(!exists.length) throw new HttpError(404,"Pagamento não encontrado.");
      let bytes:Uint8Array; try{bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));}catch{throw new HttpError(400,"Arquivo inválido.");}
      const bucket="financeiro-comprovantes";
      const {error:bucketError}=await authAdmin.storage.getBucket(bucket);
      if(bucketError){const {error}=await authAdmin.storage.createBucket(bucket,{public:false,fileSizeLimit:5242880,allowedMimeTypes:["application/pdf","image/jpeg","image/png","image/webp"]});if(error)throw new HttpError(500,"Não foi possível preparar o armazenamento.");}
      const key=kind+"/"+id+"/"+(kind==="payment"?recipient+"/":"")+crypto.randomUUID();
      const {error}=await authAdmin.storage.from(bucket).upload(key,bytes,{contentType:mime,upsert:false});
      if(error)throw new HttpError(500,"Não foi possível enviar o comprovante.");
      const setting="receipt:"+kind+":"+id+(kind==="payment"?":"+recipient:"");
      await db`INSERT INTO financeiro.system_settings(setting_key,setting_value) VALUES(${setting},${db.json({key,name,mime})}) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value`;
      return {ok:true};
    }
    case "receipts.list": {
      const rows=await db`SELECT setting_key,setting_value FROM financeiro.system_settings WHERE setting_key LIKE 'receipt:%'`;
      return {receipts:Object.fromEntries(rows.map(r=>[r.setting_key,r.setting_value]))};
    }
    case "receipts.open": {
      const kind=String(body.kind||""), id=positiveId(body.id), recipient=String(body.recipient||"");
      if(!["advance","payment"].includes(kind)||(kind==="payment"&&!["broker","agency","manager","director"].includes(recipient)))throw new HttpError(400,"Comprovante inválido.");
      const setting="receipt:"+kind+":"+id+(kind==="payment"?":"+recipient:"");
      const rows=await db`SELECT setting_value FROM financeiro.system_settings WHERE setting_key=${setting}`;
      if(!rows.length)throw new HttpError(404,"Comprovante não encontrado.");
      const {data,error}=await authAdmin.storage.from("financeiro-comprovantes").createSignedUrl(rows[0].setting_value.key,60);
      if(error||!data)throw new HttpError(500,"Não foi possível abrir o comprovante.");
      return {url:data.signedUrl};
    }

    case "settings.get": {
      const rows = await db`SELECT setting_key, setting_value FROM financeiro.system_settings ORDER BY setting_key`;
      const settings: Record<string, unknown> = {};
      for (const row of rows) settings[row.setting_key] = row.setting_value;
      return { settings: { ...settings, company_name: settings.company_name ?? "Kerber Imóveis", default_tax_rate: settings.default_tax_rate ?? 0, broker_payout_rate: settings.broker_payout_rate ?? DEFAULT_PAYOUT_RATES.broker, manager_payout_rate: settings.manager_payout_rate ?? DEFAULT_PAYOUT_RATES.manager, director_payout_rate: settings.director_payout_rate ?? DEFAULT_PAYOUT_RATES.director, report_email: settings.report_email ?? "kerberimoveis@gmail.com", report_timezone: settings.report_timezone ?? "America/Sao_Paulo" } };
    }

    case "settings.update": {
      const input = body.settings || {};
      const allowed = new Set(["company_name","default_tax_rate","broker_payout_rate","manager_payout_rate","director_payout_rate","report_email","report_timezone","system_name","logo_url","brand_primary_color","brand_secondary_color","pdf_header","pdf_footer","pdf_fields","report_default_filters","report_brokerages","report_export_format","report_default_period","invoice_required_fields","invoice_notifications","invoice_categories_notes","invoice_followup_days","decimal_places","rounding_mode","session_timeout_minutes"]);
      const entries = Object.entries(input);
      if (!entries.length) throw new HttpError(400, "Nenhuma configuração foi informada.");
      for (const [key] of entries) if (!allowed.has(key)) throw new HttpError(400, "Configuração não permitida: " + key);
      const normalized: Record<string, unknown> = {};
      for (const [key, raw] of entries) {
        if (key === "company_name") { const value = String(raw ?? "").trim(); if (!value || value.length > 120) throw new HttpError(400, "Nome da empresa inválido."); normalized[key] = value; }
        else if (key === "default_tax_rate") normalized[key] = numeric(raw, "Percentual padrão de imposto", 0, 100);
        else if (["broker_payout_rate", "manager_payout_rate", "director_payout_rate"].includes(key)) normalized[key] = numeric(raw, "Percentual de repasse", 0, 100);
        else if (key === "report_email") { const value = String(raw ?? "").trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new HttpError(400, "E-mail de relatórios inválido."); normalized[key] = value; }
        else if (key === "report_timezone") { const value = String(raw ?? "").trim(); try { new Intl.DateTimeFormat("pt-BR", { timeZone: value }); } catch { throw new HttpError(400, "Fuso horário inválido."); } normalized[key] = value; }
        else normalized[key] = raw;
      }
      await db.begin(async tx => {
        for (const [key, value] of Object.entries(normalized)) {
          await tx`INSERT INTO financeiro.system_settings (setting_key, setting_value, description, updated_by, updated_at)
            VALUES (${key}, ${JSON.stringify(value)}::jsonb, ${"Configuração geral: " + key}, ${admin.id}, NOW())
            ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, description = EXCLUDED.description, updated_by = EXCLUDED.updated_by, updated_at = NOW()`;
          await audit(tx, admin.id, "update", "system_settings", null, { settingKey: key, value });
        }
      });
      return { ok: true, settings: normalized };
    }
    case "catalog.list": {
      const type=String(body.type||"");
      if(type==="brokerages")return await db`SELECT id,name,active FROM financeiro.brokerages ORDER BY name`;
      if(type==="brokers")return await db`SELECT b.id,b.name,b.brokerage_id,b.active,br.name AS brokerage_name FROM financeiro.brokers b JOIN financeiro.brokerages br ON br.id=b.brokerage_id ORDER BY b.name`;
      if(type==="builders")return await db`SELECT id,name,active,default_commission_rate FROM financeiro.builders ORDER BY name`;
      if(type==="developments")return await db`SELECT d.id,d.name,d.builder_id,d.active,b.name AS builder_name FROM financeiro.developments d JOIN financeiro.builders b ON b.id=d.builder_id ORDER BY b.name,d.name`;
      if(type==="invoice_categories")return await db`SELECT id,name,active FROM financeiro.invoice_categories ORDER BY name`;
      throw new HttpError(400,"Tipo de cadastro inválido.");
    }
    case "catalog.save": {
      const type=String(body.type||""),x=body.item||{},id=x.id?positiveId(x.id):null,name=String(x.name||"").trim();
      if(!name||name.length>160)throw new HttpError(400,"Informe um nome válido.");
      let r:any;
      if(type==="brokerages")r=await db.begin(async tx=>{const q=id?await tx`UPDATE financeiro.brokerages SET name=${name} WHERE id=${id} RETURNING id`:await tx`INSERT INTO financeiro.brokerages(name) VALUES(${name}) RETURNING id`;if(!q.length)throw new HttpError(404,"Imobiliária não encontrada.");await audit(tx,admin.id,id?"update":"create","brokerage",Number(q[0].id),{name});return q[0]});
      else if(type==="brokers"){const brokerageId=positiveId(x.brokerage_id);const ok=await db`SELECT id FROM financeiro.brokerages WHERE id=${brokerageId} AND active`;if(!ok.length)throw new HttpError(400,"Imobiliária inválida.");r=await db.begin(async tx=>{const q=id?await tx`UPDATE financeiro.brokers SET name=${name},brokerage_id=${brokerageId} WHERE id=${id} RETURNING id`:await tx`INSERT INTO financeiro.brokers(name,brokerage_id) VALUES(${name},${brokerageId}) RETURNING id`;if(!q.length)throw new HttpError(404,"Corretor não encontrado.");await audit(tx,admin.id,id?"update":"create","broker",Number(q[0].id),{name,brokerageId});return q[0]})}
      else if(type==="builders"){const rate=x.default_commission_rate===""||x.default_commission_rate==null?null:numeric(x.default_commission_rate,"Comissão padrão",0,100);r=await db.begin(async tx=>{const q=id?await tx`UPDATE financeiro.builders SET name=${name},default_commission_rate=${rate} WHERE id=${id} RETURNING id`:await tx`INSERT INTO financeiro.builders(name,default_commission_rate) VALUES(${name},${rate}) RETURNING id`;if(!q.length)throw new HttpError(404,"Construtora não encontrada.");await audit(tx,admin.id,id?"update":"create","builder",Number(q[0].id),{name,defaultCommissionRate:rate});return q[0]})}
      else if(type==="developments"){const builderId=positiveId(x.builder_id);const ok=await db`SELECT id FROM financeiro.builders WHERE id=${builderId} AND active`;if(!ok.length)throw new HttpError(400,"Construtora inválida.");r=await db.begin(async tx=>{const q=id?await tx`UPDATE financeiro.developments SET name=${name},builder_id=${builderId},updated_at=NOW() WHERE id=${id} RETURNING id`:await tx`INSERT INTO financeiro.developments(name,builder_id) VALUES(${name},${builderId}) RETURNING id`;if(!q.length)throw new HttpError(404,"Empreendimento não encontrado.");await audit(tx,admin.id,id?"update":"create","development",Number(q[0].id),{name,builderId});return q[0]})}
      else if(type==="invoice_categories")r=await db.begin(async tx=>{const q=id?await tx`UPDATE financeiro.invoice_categories SET name=${name},updated_at=NOW() WHERE id=${id} RETURNING id`:await tx`INSERT INTO financeiro.invoice_categories(name) VALUES(${name}) RETURNING id`;if(!q.length)throw new HttpError(404,"Categoria não encontrada.");await audit(tx,admin.id,id?"update":"create","invoice_category",Number(q[0].id),{name});return q[0]});
      else throw new HttpError(400,"Tipo de cadastro inválido.");return {ok:true,id:r.id};
    }
    case "catalog.toggle": {
      const type=String(body.type||""),id=positiveId(body.id),active=body.active===true;const tables:Record<string,string>={brokerages:"brokerages",brokers:"brokers",builders:"builders",developments:"developments",invoice_categories:"invoice_categories"};const table=tables[type];if(!table)throw new HttpError(400,"Tipo inválido.");
      const rows=await db.begin(async tx=>{const q=await tx.unsafe("UPDATE financeiro."+table+" SET active=$1"+(["developments","invoice_categories"].includes(table)?",updated_at=NOW()":"")+" WHERE id=$2 RETURNING id",[active,id]);if(!q.length)throw new HttpError(404,"Cadastro não encontrado.");await audit(tx,admin.id,"update",type,id,{active});return q[0]});return {ok:true,id:rows.id};
    }
    case "audit.list": return await db`SELECT a.id,a.action,a.entity_type,a.entity_id,a.details,a.created_at,ad.name AS administrator_name FROM financeiro.audit_log a LEFT JOIN financeiro.administrators ad ON ad.id=a.administrator_id ORDER BY a.created_at DESC LIMIT 300`;
    case "admins.list":
      return await db`SELECT id, name, email, active, created_at FROM financeiro.administrators ORDER BY name`;

    case "admins.create": {
      const name = String(body.name || "").trim();
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 128 || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
        throw new HttpError(400, "Informe nome, e-mail válido e senha com pelo menos 8 caracteres, 1 número e 1 caractere especial.");
      }
      const { data, error } = await authAdmin.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { display_name: name },
      });
      if (error || !data.user) throw new HttpError(400, error?.message || "Não foi possível criar o usuário.");
      try {
        const result = await db.begin(async tx => {
          const inserted = await tx`
            INSERT INTO financeiro.administrators (name, email, auth_user_id)
            VALUES (${name}, ${email}, ${data.user.id}) RETURNING id
          `;
          await audit(tx, admin.id, "create", "administrator", Number(inserted[0].id), { email });
          return inserted[0];
        });
        return { id: result.id };
      } catch (error) {
        await authAdmin.auth.admin.deleteUser(data.user.id);
        if ((error as any)?.code === "23505") throw new HttpError(409, "Já existe um administrador com este e-mail.");
        throw error;
      }
    }

    case "admins.password": {
      const id = positiveId(body.adminId);
      const password = String(body.password || "");
      if (password.length < 8 || password.length > 128 || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
        throw new HttpError(400, "A nova senha deve ter pelo menos 8 caracteres, 1 número e 1 caractere especial.");
      }
      const rows = await db`SELECT id, auth_user_id, email FROM financeiro.administrators WHERE id = ${id} LIMIT 1`;
      if (!rows.length) throw new HttpError(404, "Administrador não encontrado.");
      if (!rows[0].auth_user_id) throw new HttpError(409, "Este administrador ainda não está vinculado a uma conta de autenticação.");
      const { error } = await authAdmin.auth.admin.updateUserById(rows[0].auth_user_id, { password });
      if (error) throw new HttpError(400, error.message || "Não foi possível alterar a senha.");
      await db.begin(async tx => {
        await audit(tx, admin.id, "password_reset", "administrator", id, { email: rows[0].email });
      });
      return { ok: true };
    }

    case "admins.toggle": {
      const id = positiveId(body.adminId);
      const active = body.active === true;
      if (id === Number(admin.id) && !active) throw new HttpError(400, "Você não pode desativar sua própria conta.");
      const result = await db.begin(async tx => {
        const updated = await tx`
          UPDATE financeiro.administrators SET active = ${active}, updated_at = NOW()
          WHERE id = ${id} RETURNING id
        `;
        if (!updated.length) throw new HttpError(404, "Administrador não encontrado.");
        await audit(tx, admin.id, "update", "administrator", id, { active });
        return updated[0];
      });
      return { ok: true, id: result.id };
    }

    default:
      throw new HttpError(400, "Operação não reconhecida.");
  }
}

Deno.serve(async (req: Request) => {
  const headers = cors(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return Response.json({ error: "Método não permitido." }, { status: 405, headers });
  try {
    const origin = req.headers.get("origin");
    if (origin && !isAllowedOrigin(origin)) throw new HttpError(403, "Origem não autorizada.");
    const admin = await authenticate(req);
    const body = await req.json().catch(() => ({}));
    const result = await handle(String(body.action || ""), body, admin);
    return Response.json(result, { headers: { ...headers, "Content-Type": "application/json" } });
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status >= 500) console.error("financeiro-api:", error);
    return Response.json(
      { error: error instanceof HttpError ? error.message : "Erro interno do serviço financeiro." },
      { status, headers: { ...headers, "Content-Type": "application/json" } },
    );
  }
});
