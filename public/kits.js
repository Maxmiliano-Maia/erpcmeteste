import { db, auth } from "./firebase.js";
import { ref, get, set, push, update, remove } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

// Lista de materiais para autocompletar
export const materiaisSugeridos = [
  "Pinça Kelly", "Pinça Dente de Rato", "Pinça Backaus", "Pinça Anatômica",
  "Tesoura Mayo", "Tesoura Metzenbaum", "Bisturi (cabo)", "Lâmina de Bisturi",
  "Porta-agulha", "Afastador", "Cânula de Aspiração", "Clamp", "Fio Cirúrgico",
  "Seringa", "Agulha", "Cuba Rim", "Cuba Pequena", "Cuba Redonda", "Cuba Redonda Grande",
  "Campo Fenestrado", "Compressa", "Gaze", "Cureta", "Perfurador", "Osteótomo",
  "Serra", "Fórceps", "Espéculo", "Sonda", "Allis", "Allis Baby", "Backaus", "Backhaus",
  "Kocher Reta com Dente", "Kocher Reta sem Dente", "Kocher Curva sem Dente",
  "Foerster Reta com Serrilha", "Foerster Curva com Serrilha", "Foerster Reta",
  "Dissecção com Dente", "Dissecção sem Dente", "Dissecção Anatômica com Serrilha",
  "Adson sem Dente", "Adson com Dente", "Mixter", "Duval Collin", "Collin Coração",
  "Faure Uterina", "Rochester Pean", "Aspirador Pool Curvo", "Lâmina Maleável",
  "Válvula Doyan", "Baby Cock Longa", "Mosquito", "Endoscópio", "Nebulizador",
  "Circuito Respiratório", "Termômetro", "Manguito", "Estetoscópio", "Comadre"
];

// Função auxiliar para criar materiais com quantidade (repetição)
function criarMaterialComQuantidade(descricao, quantidade) {
  const result = [];
  for (let i = 0; i < quantidade; i++) {
    result.push(descricao);
  }
  return result;
}

// 7 KITS COM QUANTIDADES CORRETAS (formato array plano)
export const kitsPadrao = {
  "kit_cateterismo_neonatal": {
    nome: "CATETERISMO NEONATAL",
    materiais: [
      ...criarMaterialComQuantidade("Cuba Pequena", 1),
      ...criarMaterialComQuantidade("Porta Agulha Baby", 1),
      ...criarMaterialComQuantidade("Allis Baby", 1),
      ...criarMaterialComQuantidade("Adson sem Dente", 1),
      ...criarMaterialComQuantidade("Adson com Dente", 1),
      ...criarMaterialComQuantidade("Dissecção sem Dente", 1),
      ...criarMaterialComQuantidade("Kelly Curva (Mosquito - 9cm)", 1),
      ...criarMaterialComQuantidade("Tesoura Stevens", 1),
      ...criarMaterialComQuantidade("Tesoura Iris Reta", 1),
      ...criarMaterialComQuantidade("Tesoura Mayo Pequena", 1),
      ...criarMaterialComQuantidade("Kelly Curva", 1),
      ...criarMaterialComQuantidade("Kelly Reta", 1)
    ]
  },
  "kit_caixa_basica": {
    nome: "CAIXA BÁSICA",
    materiais: [
      ...criarMaterialComQuantidade("Cuba Redonda 10x05 (Pequena)", 1),
      ...criarMaterialComQuantidade("Kelly Reta Média 16cm", 4),
      ...criarMaterialComQuantidade("Kelly Curva Média 16cm", 4),
      ...criarMaterialComQuantidade("Tesoura Metzenbaum Reta 20cm", 1),
      ...criarMaterialComQuantidade("Tesoura Metzenbaum Curva 20cm", 1),
      ...criarMaterialComQuantidade("Kocher Reta com Dente 14cm", 1),
      ...criarMaterialComQuantidade("Kocher Reta sem Dente 14cm", 1),
      ...criarMaterialComQuantidade("Foerster Reta com Serrilha 16cm", 2),
      ...criarMaterialComQuantidade("Backaus (Pinça de Campo) 13cm", 4),
      ...criarMaterialComQuantidade("Cabo de Bisturi Nº 04", 1),
      ...criarMaterialComQuantidade("Allis 20cm", 2),
      ...criarMaterialComQuantidade("Afastador de Farabeuf 14cm", 2),
      ...criarMaterialComQuantidade("Pinça Dissecção com Dente 16cm (Média)", 1),
      ...criarMaterialComQuantidade("Pinça Dissecção sem Dente 16cm (Média)", 1),
      ...criarMaterialComQuantidade("Porta Agulha Mayo Hegar com Vídea Delicado 20cm", 1),
      ...criarMaterialComQuantidade("Porta Agulha Mayo Hegar 20cm", 1)
    ]
  },
  "kit_colecistectomia": {
    nome: "COLECISTECTOMIA",
    materiais: [
      ...criarMaterialComQuantidade("Lâmina Maleável G 33x40mm", 1),
      ...criarMaterialComQuantidade("Lâmina Maleável P 30x25mm", 1),
      ...criarMaterialComQuantidade("Válvula Doyan 120x60mm", 1),
      ...criarMaterialComQuantidade("Válvula Doyan 90x60mm", 1),
      ...criarMaterialComQuantidade("Cuba Redonda Grande", 1),
      ...criarMaterialComQuantidade("Baby Cock Longa 20cm", 2),
      ...criarMaterialComQuantidade("Foerster Curva com Serrilha 24cm", 2),
      ...criarMaterialComQuantidade("Foerster Reta 24cm", 1),
      ...criarMaterialComQuantidade("Foerster Reta 16cm", 1),
      ...criarMaterialComQuantidade("Mixter 23cm", 1),
      ...criarMaterialComQuantidade("Mixter 20cm", 1),
      ...criarMaterialComQuantidade("Tesoura Metzembaum Curva 23cm", 1),
      ...criarMaterialComQuantidade("Tesoura Metzembaum Reta 20cm", 1),
      ...criarMaterialComQuantidade("Tesoura Cirúrgica Romba 19cm", 1),
      ...criarMaterialComQuantidade("Porta Agulha Mayo Hegar 20cm", 3),
      ...criarMaterialComQuantidade("Dissecção Anatômica com Serrilha 16cm", 1),
      ...criarMaterialComQuantidade("Dissecção Anatômica com Serrilha 25cm", 1),
      ...criarMaterialComQuantidade("Dissecção com Dente 16cm", 1),
      ...criarMaterialComQuantidade("Dissecção com Dente 25cm", 1),
      ...criarMaterialComQuantidade("Allis 20cm", 2),
      ...criarMaterialComQuantidade("Backhaus 13cm", 6),
      ...criarMaterialComQuantidade("Kelly Reta 16cm", 6),
      ...criarMaterialComQuantidade("Kelly Curva 16cm", 6),
      ...criarMaterialComQuantidade("Afastador Farabeuf Adulto Médio", 2),
      ...criarMaterialComQuantidade("Cabo de Bisturi Frio Nº 03", 1),
      ...criarMaterialComQuantidade("Cabo de Bisturi Frio Nº 04", 1),
      ...criarMaterialComQuantidade("Duval Collin 20cm", 1),
      ...criarMaterialComQuantidade("Duval Collin 18cm", 2),
      ...criarMaterialComQuantidade("Aspirador Pool Curvo", 1)
    ]
  },
  "kit_histerectomia": {
    nome: "HISTERECTOMIA",
    materiais: [
      ...criarMaterialComQuantidade("Cuba Rim", 1),
      ...criarMaterialComQuantidade("Bisturi Frio Nº 04", 1),
      ...criarMaterialComQuantidade("Afastadores de Farabeuf 18cm", 2),
      ...criarMaterialComQuantidade("Lâmina Maleável 30cm", 1),
      ...criarMaterialComQuantidade("Válvula Doyen Maior 13cm", 1),
      ...criarMaterialComQuantidade("Válvula Doyen Menor 8cm", 1),
      ...criarMaterialComQuantidade("Backaus 13cm", 6),
      ...criarMaterialComQuantidade("Kelly Reta 16cm", 6),
      ...criarMaterialComQuantidade("Kelly Curva 16cm", 6),
      ...criarMaterialComQuantidade("Dissecção sem Dente 20cm", 1),
      ...criarMaterialComQuantidade("Dissecção com Dente 20cm", 1),
      ...criarMaterialComQuantidade("Porta Agulha Mayo Hegar 20cm", 1),
      ...criarMaterialComQuantidade("Porta Agulha Mayo Hegar com Vídea Delicado 20cm", 1),
      ...criarMaterialComQuantidade("Faure Uterina", 2),
      ...criarMaterialComQuantidade("Allis 25cm", 2),
      ...criarMaterialComQuantidade("Foerster Reta (Longa) com Serrilha 25cm", 1),
      ...criarMaterialComQuantidade("Foerster Reta com Serrilha 20cm", 1),
      ...criarMaterialComQuantidade("Collin Coração 16cm", 1),
      ...criarMaterialComQuantidade("Kocher Reta sem Dente 20cm", 2),
      ...criarMaterialComQuantidade("Kocher Reta com Dente 20cm", 2),
      ...criarMaterialComQuantidade("Kocher Curva sem Dente 20cm", 2),
      ...criarMaterialComQuantidade("Tesoura Cirúrgica Romba Reta 19cm", 1),
      ...criarMaterialComQuantidade("Tesoura Metzenbaum Reta 20cm", 1),
      ...criarMaterialComQuantidade("Tesoura Metzenbaum Nelson Curva 23cm", 1)
    ]
  },
  "kit_postectomia": {
    nome: "POSTECTOMIA",
    materiais: [
      ...criarMaterialComQuantidade("Kelly Reta (14cm ou maior)", 2),
      ...criarMaterialComQuantidade("Kelly Curva (14cm ou maior)", 2),
      ...criarMaterialComQuantidade("Dissecção sem Dente (Pequena ou Média)", 1),
      ...criarMaterialComQuantidade("Cabo de Bisturi Nº 03", 1),
      ...criarMaterialComQuantidade("Tesoura", 1),
      ...criarMaterialComQuantidade("Porta Agulha", 1),
      ...criarMaterialComQuantidade("Backaus (Pequenas)", 2),
    ]
  },
  "kit_parto_cme_hmda": {
    nome: "PARTO CME HMDA",
    materiais: [
      ...criarMaterialComQuantidade("Pinça Rochester Pean 16 ou 18 cm", 2),
      ...criarMaterialComQuantidade("Pinça de Dissecção sem Dente", 1),
      ...criarMaterialComQuantidade("Pinça Collin", 1),
      ...criarMaterialComQuantidade("Porta Agulha 16 cm", 1),
      ...criarMaterialComQuantidade("Tesoura Metzembaum 16 cm", 1)
    ]
  },
  "kit_urologia_pincas": {
    nome: "UROLOGIA - PINCAS",
    materiais: [
      ...criarMaterialComQuantidade("Dissecção sem Dente", 1),
      ...criarMaterialComQuantidade("Kelly Curva (14cm ou maior)", 1),
      ...criarMaterialComQuantidade("Kelly Reta (14cm ou maior)", 1),
      ...criarMaterialComQuantidade("Cabo de Bisturi Nº 03", 1),
      ...criarMaterialComQuantidade("Tesoura", 1),
      ...criarMaterialComQuantidade("Porta Agulha", 1),
      ...criarMaterialComQuantidade("Backaus (Pequena)", 2),
      ...criarMaterialComQuantidade("Dissecção/Adson", 1)
    ]
  }
};

// Função para cadastrar um novo kit
export async function cadastrarKit(nome, materiais) {
  const kitId = nome.toLowerCase().replace(/ /g, "_");
  await set(ref(db, `kits/${kitId}`), {
    nome: nome,
    materiais: materiais,
    dataCriacao: Date.now()
  });
  return kitId;
}

// Função para listar todos os kits
export async function listarKits() {
  const snap = await get(ref(db, "kits"));
  const kits = snap.val() || {};
  for (let [id, kit] of Object.entries(kitsPadrao)) {
    if (!kits[id]) {
      await set(ref(db, `kits/${id}`), { ...kit, dataCriacao: Date.now() });
      kits[id] = kit;
    }
  }
  return kits;
}

// ==================== FUNÇÕES DE DATA DE VALIDADE ====================
export function calcularDataValidade(tipo = "normal") {
  const data = new Date();
  let dias = 30;
  switch (tipo) {
    case "critico": dias = 30; break;
    case "semi_critico": dias = 60; break;
    case "nao_critico": dias = 90; break;
    default: dias = 30;
  }
  data.setDate(data.getDate() + dias);
  return {
    timestamp: data.getTime(),
    dataFormatada: data.toLocaleDateString("pt-BR"),
    diasRestantes: dias,
    tipo,
    dataISO: data.toISOString()
  };
}

export function determinarTipoMaterial(status) {
  if (status === "critico") return "critico";
  if (status === "semi_critico") return "semi_critico";
  if (status === "nao_critico") return "nao_critico";
  return "normal";
}

export function verificarDiasRestantes(dataValidade) {
  if (!dataValidade) return null;
  const hoje = new Date();
  const validade = new Date(dataValidade);
  const diffTime = validade - hoje;
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays;
}

// ==================== FUNÇÃO PARA BUSCAR CLASSIFICAÇÃO DO MATERIAL ====================
async function buscarClassificacaoMaterial(nomeMaterial) {
  try {
    const catalogoSnap = await get(ref(db, "materiais_cadastrados"));
    const catalogo = catalogoSnap.val() || {};
    for (let id in catalogo) {
      if (catalogo[id].nome === nomeMaterial) {
        return catalogo[id].classificacao || "critico";
      }
    }
    return "critico";
  } catch (error) {
    console.error("Erro ao buscar classificação:", error);
    return "critico";
  }
}

// ==================== ADICIONAR KIT AO FLUXO ====================
export async function adicionarKitAoFluxo(kitId, kitNome, materiais, quantidade = 1) {
  const materiaisCriados = [];
  const kitGroupId = Date.now().toString();
  const dataAtual = new Date();
  for (let i = 0; i < quantidade; i++) {
    for (const materialNome of materiais) {
      const classificacao = await buscarClassificacaoMaterial(materialNome);
      let diasValidade = 30;
      if (classificacao === "semi_critico") diasValidade = 60;
      else if (classificacao === "nao_critico") diasValidade = 90;
      const dataValidade = new Date(dataAtual);
      dataValidade.setDate(dataValidade.getDate() + diasValidade);
      const loteTemp = `KIT_${kitGroupId}_${i+1}`;
      const novoMaterialRef = push(ref(db, "materiais"));
      await set(novoMaterialRef, {
        lote: loteTemp,
        loteOriginal: null,
        descricao: materialNome,
        status: "conferencia",
        quantidade: 1,
        kitId: kitId,
        kitNome: kitNome,
        kitGroupId: kitGroupId,
        tipoMaterial: classificacao,
        classificacao: classificacao,
        dataValidade: dataValidade.toISOString(),
        dataValidadeFormatada: dataValidade.toLocaleDateString("pt-BR"),
        dataCriacao: Date.now(),
        loteBloqueado: false
      });
      materiaisCriados.push(materialNome);
    }
  }
  const dataValidadeExemplo = new Date(dataAtual);
  dataValidadeExemplo.setDate(dataValidadeExemplo.getDate() + 30);
  return { materiaisCriados, kitGroupId, dataValidade: dataValidadeExemplo.toLocaleDateString("pt-BR") };
}

// ==================== ADICIONAR MATERIAL INDIVIDUAL ====================
export async function adicionarMaterialIndividual(descricao, quantidade, status = "conferencia") {
  const loteTemp = `IND_${Date.now()}`;
  const classificacao = await buscarClassificacaoMaterial(descricao);
  const dataAtual = new Date();
  let diasValidade = 30;
  if (classificacao === "semi_critico") diasValidade = 60;
  else if (classificacao === "nao_critico") diasValidade = 90;
  const dataValidade = new Date(dataAtual);
  dataValidade.setDate(dataValidade.getDate() + diasValidade);
  const novoMaterialRef = push(ref(db, "materiais"));
  await set(novoMaterialRef, {
    lote: loteTemp,
    loteOriginal: null,
    descricao,
    status,
    quantidade,
    classificacao,
    tipoMaterial: classificacao,
    dataValidade: dataValidade.toISOString(),
    dataValidadeFormatada: dataValidade.toLocaleDateString("pt-BR"),
    dataCriacao: Date.now(),
    loteBloqueado: false
  });
  return { lote: loteTemp, dataValidade: dataValidade.toLocaleDateString("pt-BR") };
}

// ==================== ATUALIZAR VALIDADE POR CLASSIFICAÇÃO ====================
export async function atualizarValidadePorClassificacao(id, classificacao, diasCustom = null) {
  let dias = 30, tipo = "critico";
  if (diasCustom !== null) { dias = diasCustom; tipo = classificacao; }
  else if (classificacao === "critico") { dias = 30; tipo = "critico"; }
  else if (classificacao === "semi_critico") { dias = 60; tipo = "semi_critico"; }
  else if (classificacao === "nao_critico") { dias = 90; tipo = "nao_critico"; }
  const dataAtual = new Date();
  const dataValidade = new Date(dataAtual);
  dataValidade.setDate(dataAtual.getDate() + dias);
  await update(ref(db, `materiais/${id}`), {
    tipoMaterial: tipo,
    classificacao,
    dataValidade: dataValidade.toISOString(),
    dataValidadeFormatada: dataValidade.toLocaleDateString("pt-BR")
  });
  return { dataValidade, dias };
}

// ==================== FUNÇÕES DE KIT COMPLETO ====================
export async function verificarKitCompleto(kitGroupId) {
  const snap = await get(ref(db, "materiais"));
  const materiais = snap.val() || {};
  const materiaisDoKit = [];
  for (let id in materiais) {
    const m = materiais[id];
    if (m.kitGroupId === kitGroupId && !m.agrupadoNoKit) materiaisDoKit.push({ id, ...m });
  }
  if (materiaisDoKit.length === 0) return false;
  const todosNoArsenal = materiaisDoKit.every(m => m.status === "arsenal_nao_critico" || m.status === "arsenal_critico");
  const primeiroMaterial = materiaisDoKit[0];
  if (todosNoArsenal && materiaisDoKit.length > 0) {
    const kitCompletoRef = push(ref(db, "materiais"));
    await set(kitCompletoRef, {
      lote: `KIT_${primeiroMaterial.kitGroupId}`,
      descricao: `🎯 KIT: ${primeiroMaterial.kitNome}`,
      status: "arsenal_nao_critico",
      quantidade: 1,
      kitId: primeiroMaterial.kitId,
      kitNome: primeiroMaterial.kitNome,
      kitGroupId: primeiroMaterial.kitGroupId,
      kitCompleto: true,
      materiaisDoKit: materiaisDoKit.map(m => ({ descricao: m.descricao, id: m.id, quantidade: m.quantidade || 1 })),
      dataValidade: primeiroMaterial.dataValidade,
      dataValidadeFormatada: primeiroMaterial.dataValidadeFormatada,
      dataCriacao: Date.now()
    });
    for (const m of materiaisDoKit) {
      await update(ref(db, `materiais/${m.id}`), { agrupadoNoKit: kitCompletoRef.key });
    }
    return true;
  }
  return false;
}

export async function desmancharKit(kitId) {
  const snap = await get(ref(db, `materiais/${kitId}`));
  const kit = snap.val();
  if (!kit || !kit.kitCompleto) return false;
  for (const material of kit.materiaisDoKit || []) {
    await update(ref(db, `materiais/${material.id}`), { agrupadoNoKit: null, status: "arsenal_nao_critico" });
  }
  await remove(ref(db, `materiais/${kitId}`));
  return true;
}

export async function reagruparKit(kitGroupId, kitNome, kitIdOriginal) {
  const snap = await get(ref(db, "materiais"));
  const materiais = snap.val() || {};
  const materiaisDoKit = [];
  for (let id in materiais) {
    const m = materiais[id];
    if (m.kitGroupId === kitGroupId && m.status === "arsenal_nao_critico" && !m.agrupadoNoKit) {
      materiaisDoKit.push({ id, ...m });
    }
  }
  if (materiaisDoKit.length > 0) {
    const primeiroMaterial = materiaisDoKit[0];
    const kitCompletoRef = push(ref(db, "materiais"));
    await set(kitCompletoRef, {
      lote: `KIT_${kitGroupId}`,
      descricao: `🎯 KIT: ${kitNome}`,
      status: "arsenal_nao_critico",
      quantidade: 1,
      kitId: kitIdOriginal,
      kitNome: kitNome,
      kitGroupId: kitGroupId,
      kitCompleto: true,
      materiaisDoKit: materiaisDoKit.map(m => ({ descricao: m.descricao, id: m.id, quantidade: m.quantidade || 1 })),
      dataValidade: primeiroMaterial.dataValidade,
      dataValidadeFormatada: primeiroMaterial.dataValidadeFormatada,
      dataCriacao: Date.now()
    });
    for (const m of materiaisDoKit) {
      await update(ref(db, `materiais/${m.id}`), { agrupadoNoKit: kitCompletoRef.key });
    }
    return true;
  }
  return false;
}

// Adiciona kit ao fluxo com status e setor personalizados
export async function adicionarKitAoFluxoComStatus(kitId, kitNome, materiais, quantidade = 1, statusInicial = "conferencia", setorDestino = null) {
  const materiaisCriados = [];
  const kitGroupId = Date.now().toString();
  const dataAtual = new Date();

  for (let i = 0; i < quantidade; i++) {
    for (const materialNome of materiais) {
      const classificacao = await buscarClassificacaoMaterial(materialNome);
      let diasValidade = 30;
      if (classificacao === "semi_critico") diasValidade = 60;
      else if (classificacao === "nao_critico") diasValidade = 90;
      const dataValidade = new Date(dataAtual);
      dataValidade.setDate(dataValidade.getDate() + diasValidade);
      const loteTemp = `KIT_${kitGroupId}_${i+1}`;

      const novoMaterialRef = push(ref(db, "materiais"));
      const materialData = {
        lote: loteTemp,
        loteOriginal: null,
        descricao: materialNome,
        status: statusInicial,
        quantidade: 1,
        kitId: kitId,
        kitNome: kitNome,
        kitGroupId: kitGroupId,
        tipoMaterial: classificacao,
        classificacao: classificacao,
        dataValidade: dataValidade.toISOString(),
        dataValidadeFormatada: dataValidade.toLocaleDateString("pt-BR"),
        dataCriacao: Date.now(),
        loteBloqueado: false
      };
      if (statusInicial === "em_uso" && setorDestino) {
        materialData.setorDestino = setorDestino;
        materialData.dataEmUso = Date.now();
        materialData.usuarioEmUso = auth.currentUser?.email || "sistema";
      }
      await set(novoMaterialRef, materialData);
      materiaisCriados.push(materialNome);
    }
  }
  const dataValidadeExemplo = new Date(dataAtual);
  dataValidadeExemplo.setDate(dataValidadeExemplo.getDate() + 30);
  return { materiaisCriados, kitGroupId, dataValidade: dataValidadeExemplo.toLocaleDateString("pt-BR") };
}