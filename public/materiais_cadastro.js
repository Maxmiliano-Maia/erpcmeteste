import { auth, db } from "./firebase.js";
import { logout, verificarUsuarioAtivo } from './auth.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { ref, get, set, update, remove, push } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { kitsPadrao } from './kits.js';

// ==================== VARIÁVEIS GLOBAIS ====================
let isAdmin = false;
let materiais = {};
let editandoId = null;

// ==================== FUNÇÃO AUXILIAR ====================
function formatarData(dataStr) {
  if (!dataStr) return "";
  try {
    const data = new Date(dataStr);
    if (isNaN(data.getTime())) return dataStr;
    return data.toLocaleDateString("pt-BR");
  } catch (e) {
    return dataStr;
  }
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ==================== EXTRAIR MATERIAIS DOS KITS ====================
function extrairMateriaisDosKits() {
  const materiaisUnicos = new Set();
  
  // Adicionar materiais dos kits
  for (let kitId in kitsPadrao) {
    const kit = kitsPadrao[kitId];
    if (kit.materiais && Array.isArray(kit.materiais)) {
      kit.materiais.forEach(material => {
        // Limpar descrição (remover especificações entre parênteses)
        let nomeLimpo = material.replace(/\s*\([^)]*\)/g, '').trim();
        materiaisUnicos.add(nomeLimpo);
      });
    }
  }
  
  return Array.from(materiaisUnicos).sort();
}

// ==================== CRIAR TODOS OS MATERIAIS PADRÃO ====================

function determinarClassificacaoPorNome(nome) {
  const nomeLower = nome.toLowerCase();
  
  // Materiais críticos (instrumentos cirúrgicos)
  const criticos = ["pinça", "tesoura", "bisturi", "porta-agulha", "afastador", 
                     "clamp", "kocher", "allis", "foerster", "dissecção", 
                     "kelly", "backaus", "mixter", "duval", "collin", "faure"];
  
  // Materiais semi-críticos
  const semiCriticos = ["cânula", "endoscópio", "nebulizador", "circuito", "sonda"];
  
  for (const termo of criticos) {
    if (nomeLower.includes(termo)) return "critico";
  }
  
  for (const termo of semiCriticos) {
    if (nomeLower.includes(termo)) return "semi_critico";
  }
  
  return "nao_critico";
}

function isMaterialDescartavel(nome) {
  const nomeLower = nome.toLowerCase();
  const descartaveis = ["gaze", "compressa", "seringa", "agulha", "lâmina", "fio"];
  return descartaveis.some(d => nomeLower.includes(d));
}

// ==================== VERIFICAR E CRIAR ESTRUTURA ====================
async function verificarEstrutura() {
  console.log("🔍 Verificando estrutura do banco de dados...");
  
  try {
    const testSnap = await get(ref(db, "materiais_cadastrados"));
    console.log("✅ Estrutura verificada com sucesso!");
    return true;
  } catch (error) {
    if (error.code === 'PERMISSION_DENIED') {
      console.error("❌ Erro de permissão! Configure as regras do Firebase");
      alert("⚠️ Erro de configuração!\n\nConfigure as regras do Firebase Realtime Database.");
      return false;
    }
    return true;
  }
}

// ==================== PRÉ-CADASTRO COMPLETO DE MATERIAIS HOSPITALARES ====================
async function preCadastrarMateriaisHospitalares() {
  console.log("🏥 Pré-cadastrando materiais hospitalares...");
  
  const materiaisHospitalares = [
    // ==================== INSTRUMENTAIS CIRÚRGICOS (CRÍTICOS) ====================
    // Pinças
    { nome: "Pinça Kelly Reta 14cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 100, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Kelly Curva 14cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 100, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Kelly Reta 16cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 100, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Kelly Curva 16cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 100, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Dente de Rato", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Backaus 13cm", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Anatômica 12cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Anatômica 16cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Adson com Dente", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Adson sem Dente", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Allis 20cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Allis 25cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Allis Baby", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Kocher Reta com Dente", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Kocher Reta sem Dente", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Kocher Curva sem Dente", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Foerster Reta com Serrilha 16cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Foerster Curva com Serrilha 24cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Rochester Pean 16cm", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Rochester Pean 18cm", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Mixter 20cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Mixter 23cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Duval Collin 18cm", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Duval Collin 20cm", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Collin Coração 16cm", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Faure Uterina", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Backhaus 13cm", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Pinça Baby Cock Longa 20cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    
    // Tesouras
    { nome: "Tesoura Mayo Reta 14cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Tesoura Mayo Reta 16cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Tesoura Mayo Curva 16cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Tesoura Metzenbaum Reta 20cm", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Tesoura Metzenbaum Curva 20cm", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Tesoura Metzenbaum Curva 23cm", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Tesoura Metzenbaum Nelson Curva 23cm", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Tesoura Cirúrgica Romba Reta 19cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Tesoura Iris Reta", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 60, vidaUtilDias: 30, usoUnico: false },
    { nome: "Tesoura Stevens", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 60, vidaUtilDias: 30, usoUnico: false },
    
    // Portas-agulhas
    { nome: "Porta Agulha Mayo Hegar 16cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 100, vidaUtilDias: 30, usoUnico: false },
    { nome: "Porta Agulha Mayo Hegar 20cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 100, vidaUtilDias: 30, usoUnico: false },
    { nome: "Porta Agulha Mayo Hegar com Vídea 20cm", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 100, vidaUtilDias: 30, usoUnico: false },
    { nome: "Porta Agulha Baby", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    
    // Afastadores
    { nome: "Afastador de Farabeuf 14cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Afastador de Farabeuf 18cm", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    { nome: "Afastador Farabeuf Adulto Médio", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 80, vidaUtilDias: 30, usoUnico: false },
    
    // Bisturis e lâminas
    { nome: "Bisturi Cabo Nº 03", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 100, vidaUtilDias: 30, usoUnico: false },
    { nome: "Bisturi Cabo Nº 04", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: 100, vidaUtilDias: 30, usoUnico: false },
    { nome: "Bisturi Frio Nº 04", fabricante: "Millennium", classificacao: "critico", ciclosMaximos: 100, vidaUtilDias: 30, usoUnico: false },
    { nome: "Lâmina de Bisturi Nº 22", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Lâmina de Bisturi Nº 24", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Lâmina de Bisturi Nº 15", fabricante: "Johnson & Johnson", classificacao: "critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    
    // Cânulas e aspiradores
    { nome: "Cânula de Aspiração", fabricante: "Millennium", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: false },
    { nome: "Aspirador Pool Curvo", fabricante: "Johnson & Johnson", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: false },
    
    // Válvulas e lâminas maleáveis
    { nome: "Válvula Doyan 90x60mm", fabricante: "Millennium", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: false },
    { nome: "Válvula Doyan 120x60mm", fabricante: "Millennium", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: false },
    { nome: "Válvula Doyen Maior 13cm", fabricante: "Millennium", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: false },
    { nome: "Válvula Doyen Menor 8cm", fabricante: "Millennium", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: false },
    { nome: "Lâmina Maleável G 33x40mm", fabricante: "Millennium", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: false },
    { nome: "Lâmina Maleável P 30x25mm", fabricante: "Millennium", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: false },
    { nome: "Lâmina Maleável 30cm", fabricante: "Millennium", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: false },
    
    // ==================== MATERIAIS DE CONSUMO (NÃO-CRÍTICOS) ====================
    { nome: "Gaze Estéril 7,5x7,5", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Gaze Não Estéril", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Compressa de Gaze 7,5x7,5", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Cuba Rim", fabricante: "Hospitalar", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 90, usoUnico: false },
    { nome: "Cuba Pequena", fabricante: "Hospitalar", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 90, usoUnico: false },
    { nome: "Cuba Redonda Pequena", fabricante: "Hospitalar", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 90, usoUnico: false },
    { nome: "Cuba Redonda Grande", fabricante: "Hospitalar", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 90, usoUnico: false },
    { nome: "Campo Fenestrado", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 90, usoUnico: false },
    { nome: "Campo Cirúrgico", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 90, usoUnico: true },
    { nome: "Avental Cirúrgico", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 90, usoUnico: true },
    
    // Seringas e agulhas
    { nome: "Seringa 1ml", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Seringa 3ml", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Seringa 5ml", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Seringa 10ml", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Seringa 20ml", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Seringa 50ml", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Agulha 25x7", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Agulha 25x8", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Agulha 30x7", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Agulha 40x12", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Scalp 21G", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Scalp 23G", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Scalp 25G", fabricante: "BD", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    
    // Fios cirúrgicos
    { nome: "Fio Cirúrgico Nylon 2-0", fabricante: "Johnson & Johnson", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Fio Cirúrgico Nylon 3-0", fabricante: "Johnson & Johnson", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Fio Cirúrgico Nylon 4-0", fabricante: "Johnson & Johnson", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Fio Cirúrgico Vicryl 2-0", fabricante: "Johnson & Johnson", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Fio Cirúrgico Vicryl 3-0", fabricante: "Johnson & Johnson", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Fio Cirúrgico Vicryl 4-0", fabricante: "Johnson & Johnson", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Fio Cirúrgico Prolene 2-0", fabricante: "Johnson & Johnson", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Fio Cirúrgico Prolene 3-0", fabricante: "Johnson & Johnson", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Fio Cirúrgico Prolene 4-0", fabricante: "Johnson & Johnson", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Fio Cirúrgico Catgut 2-0", fabricante: "Johnson & Johnson", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Fio Cirúrgico Catgut 3-0", fabricante: "Johnson & Johnson", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    
    // Materiais semi-críticos
    { nome: "Endoscópio", fabricante: "Olympus", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: false },
    { nome: "Nebulizador", fabricante: "Philips", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: false },
    { nome: "Circuito Respiratório", fabricante: "Philips", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: true },
    { nome: "Sonda Nasogástrica", fabricante: "Hospitalar", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: true },
    { nome: "Sonda Vesical", fabricante: "Hospitalar", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: true },
    { nome: "Sonda Foley", fabricante: "Hospitalar", classificacao: "semi_critico", ciclosMaximos: null, vidaUtilDias: 60, usoUnico: true },
    
    // Materiais não-críticos
    { nome: "Termômetro Digital", fabricante: "Hospitalar", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 90, usoUnico: false },
    { nome: "Manguito de Pressão", fabricante: "Hospitalar", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 90, usoUnico: false },
    { nome: "Estetoscópio", fabricante: "3M Littmann", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 90, usoUnico: false },
    { nome: "Oxímetro de Dedo", fabricante: "Hospitalar", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 90, usoUnico: false },
    
    // Luvas e EPIs
    { nome: "Luva Cirúrgica Estéril Nº 7,0", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Luva Cirúrgica Estéril Nº 7,5", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Luva Cirúrgica Estéril Nº 8,0", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Luva de Procedimento (Látex)", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Luva de Procedimento (Nitrile)", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 365, usoUnico: true },
    { nome: "Máscara Cirúrgica", fabricante: "3M", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Máscara N95", fabricante: "3M", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Gorro Descartável", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Avental Descartável", fabricante: "Cremer", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true },
    { nome: "Óculos de Proteção", fabricante: "3M", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: false },
    { nome: "Protetor Facial (Face Shield)", fabricante: "3M", classificacao: "nao_critico", ciclosMaximos: null, vidaUtilDias: 180, usoUnico: true }
  ];
  
  let criados = 0;
  let existentes = 0;
  
  for (const material of materiaisHospitalares) {
    // Verificar se já existe
    let existe = false;
    for (let id in materiais) {
      if (materiais[id].nome === material.nome) {
        existe = true;
        existentes++;
        break;
      }
    }
    
    if (!existe) {
      const materialData = {
        nome: material.nome,
        fabricante: material.fabricante,
        loteOriginal: null,
        dataFabricacao: null,
        classificacao: material.classificacao,
        ciclosMaximos: material.ciclosMaximos,
        vidaUtilDias: material.vidaUtilDias,
        usoUnico: material.usoUnico,
        descricao: null,
        ativo: true,
        dataCadastro: Date.now(),
        dataAtualizacao: Date.now()
      };
      
      try {
        const novoRef = push(ref(db, "materiais_cadastrados"));
        await set(novoRef, materialData);
        criados++;
      } catch (error) {
        console.error(`Erro ao criar material ${material.nome}:`, error);
      }
    }
  }
  
  console.log(`✅ Materiais hospitalares: ${criados} criados, ${existentes} existentes`);
  return { criados, existentes };
}

// ==================== CARREGAR MATERIAIS ====================
async function carregarMateriais() {
  console.log("🔄 Carregando materiais cadastrados...");
  
  try {
    const snap = await get(ref(db, "materiais_cadastrados"));
    materiais = snap.val() || {};
    
    // Se não houver materiais, criar padrão
    if (Object.keys(materiais).length === 0) {
      console.log("📦 Nenhum material encontrado. Criando 7 materiais padrão...");
      await preCadastrarMateriaisHospitalares();
      const novoSnap = await get(ref(db, "materiais_cadastrados"));
      materiais = novoSnap.val() || {};
    }
    
    console.log(`✅ ${Object.keys(materiais).length} materiais carregados`);
    aplicarFiltros();
  } catch (error) {
    console.error("Erro ao carregar materiais:", error);
    const listaDiv = document.getElementById("listaMateriais");
    if (listaDiv) {
      listaDiv.innerHTML = '<div style="text-align: center; padding: 40px; color: #dc3545;">❌ Erro ao carregar materiais. Verifique sua conexão.</div>';
    }
  }
}

function atualizarUIFiltros(totalFiltrado) {
  const totalBanco = Object.keys(materiais).length;

  const info = document.getElementById("totalInfo");
  const aviso = document.getElementById("filtrosAtivos");

  const pesquisa = document.getElementById("pesquisaMaterial")?.value;
  const classificacao = document.getElementById("filtroClassificacao")?.value;
  const status = document.getElementById("filtroStatus")?.value;

  const filtrosAtivos = pesquisa || classificacao || status;

  if (info) {
    info.innerHTML = `📊 Mostrando <b>${totalFiltrado}</b> de <b>${totalBanco}</b> materiais`;
  }

  if (aviso) {
    aviso.style.display = filtrosAtivos ? "block" : "none";
  }
}

// ==================== APLICAR FILTROS ====================
function aplicarFiltros() {
  const pesquisa = (document.getElementById("pesquisaMaterial")?.value || "").toLowerCase().trim();
  const filtroClassificacao = document.getElementById("filtroClassificacao")?.value || "";
  const filtroStatus = document.getElementById("filtroStatus")?.value || "";

  const materiaisArray = [];

  for (let id in materiais) {
    const m = materiais[id];
    if (!m.nome) continue;

    const nome = (m.nome || "").toLowerCase();
    const fabricante = (m.fabricante || "").toLowerCase();
    const lote = (m.loteOriginal || "").toLowerCase();

    // 🔎 BUSCA INTELIGENTE (tipo Google)
    if (pesquisa) {
      const termos = pesquisa.split(" ").filter(t => t);
      const textoCompleto = `${nome} ${fabricante} ${lote}`;

      const bate = termos.every(t => textoCompleto.includes(t));
      if (!bate) continue;
    }

    // 🎯 CLASSIFICAÇÃO
    if (filtroClassificacao && m.classificacao !== filtroClassificacao) continue;

    // 🔴 STATUS
    const ativo = m.ativo !== false;
    if (filtroStatus === "ativo" && !ativo) continue;
    if (filtroStatus === "inativo" && ativo) continue;

    materiaisArray.push({ id, ...m });
  }

  renderizarLista(materiaisArray);
  atualizarUIFiltros(materiaisArray.length);
}

// ==================== RENDERIZAR LISTA ====================
function renderizarLista(materiaisArray) {
  const container = document.getElementById("listaMateriais");
  const totalInfo = document.getElementById("totalInfo");
  
  if (!container) return;
  
  if (materiaisArray.length === 0) {
    container.innerHTML = '<div style="text-align: center; padding: 40px; color: #999;">📦 Nenhum material encontrado. Clique em "Novo Material" para cadastrar.</div>';
    if (totalInfo) totalInfo.innerHTML = "Mostrando 0 materiais";
    return;
  }
  
  materiaisArray.sort((a, b) => (a.nome || "").localeCompare(b.nome || ""));
  
  const classificacaoNomes = {
    critico: "🔴 Crítico",
    semi_critico: "🟡 Semicrítico",
    nao_critico: "🟢 Não crítico"
  };
  
  let html = '';
  
  for (const m of materiaisArray) {
    const statusAtivo = m.ativo !== false;
    html += `
      <div class="card-material ${!statusAtivo ? 'inativo' : ''}" data-id="${m.id}">
        <div class="card-header">
          <div class="material-nome">
            <strong>📦 ${escapeHtml(m.nome)}</strong>
            <span class="badge-classificacao badge-${m.classificacao}">${classificacaoNomes[m.classificacao] || m.classificacao}</span>
            ${m.usoUnico ? '<span class="badge-uso-unico">⚠️ USO ÚNICO</span>' : ''}
          </div>
          <span class="status-badge ${statusAtivo ? 'status-ativo' : 'status-inativo'}">
            ${statusAtivo ? '✅ ATIVO' : '❌ INATIVO'}
          </span>
        </div>
        <div class="material-info">
          ${m.fabricante ? `<span>🏭 ${escapeHtml(m.fabricante)}</span>` : ''}
          ${m.loteOriginal ? `<span>📦 Lote: ${escapeHtml(m.loteOriginal)}</span>` : ''}
          ${m.dataFabricacao ? `<span>📅 Fab: ${formatarData(m.dataFabricacao)}</span>` : ''}
          ${m.ciclosMaximos ? `<span>🔄 ${m.ciclosMaximos} ciclos</span>` : ''}
          ${m.vidaUtilDias ? `<span>📆 ${m.vidaUtilDias} dias</span>` : ''}
        </div>
        ${m.descricao ? `<div style="font-size: 11px; color: #666; margin-top: 5px;">📝 ${escapeHtml(m.descricao.substring(0, 100))}${m.descricao.length > 100 ? '...' : ''}</div>` : ''}
        <div class="material-acoes">
          <button class="btn-editar" onclick="window.editarMaterial('${m.id}')">✏️ Editar</button>
          ${statusAtivo 
            ? `<button class="btn-inativar" onclick="window.inativarMaterial('${m.id}')">🔴 Inativar</button>`
            : `<button class="btn-reativar" onclick="window.reativarMaterial('${m.id}')">🟢 Reativar</button>`
          }
          <!-- Botão Excluir - Disponível para todos os materiais -->
          <button class="btn-excluir" onclick="window.excluirMaterial('${m.id}')">🗑️ Excluir</button>
          <button class="btn-historico" onclick="window.verHistoricoMaterial('${m.id}')">📊 Histórico</button>
        </div>
      </div>
    `;
  }
  
  container.innerHTML = html;
  if (totalInfo) {
    totalInfo.innerHTML = `Mostrando ${materiaisArray.length} de ${Object.keys(materiais).length} materiais`;
  }
}

// ==================== ABRIR FORMULÁRIO ====================
function abrirFormulario(editar = false, materialData = null) {
  const formContainer = document.getElementById("formContainer");
  const formTitulo = document.getElementById("formTitulo");
  
  if (!formContainer) return;
  
  if (editar && materialData) {
    formTitulo.textContent = "✏️ Editar Material";
    document.getElementById("nomeMaterial").value = materialData.nome || "";
    document.getElementById("fabricante").value = materialData.fabricante || "";
    document.getElementById("loteOriginal").value = materialData.loteOriginal || "";
    document.getElementById("dataFabricacao").value = materialData.dataFabricacao || "";
    document.getElementById("classificacao").value = materialData.classificacao || "critico";
    document.getElementById("ciclosMaximos").value = materialData.ciclosMaximos || "";
    document.getElementById("vidaUtilDias").value = materialData.vidaUtilDias || "";
    document.getElementById("usoUnico").checked = materialData.usoUnico || false;
    document.getElementById("descricao").value = materialData.descricao || "";
    editandoId = materialData.id; // IMPORTANTE: Pega o ID do objeto
    console.log("Editando ID salvo:", editandoId);
  } else {
    formTitulo.textContent = "➕ Cadastrar Novo Material";
    document.getElementById("nomeMaterial").value = "";
    document.getElementById("fabricante").value = "";
    document.getElementById("loteOriginal").value = "";
    document.getElementById("dataFabricacao").value = "";
    document.getElementById("classificacao").value = "critico";
    document.getElementById("ciclosMaximos").value = "";
    document.getElementById("vidaUtilDias").value = "";
    document.getElementById("usoUnico").checked = false;
    document.getElementById("descricao").value = "";
    editandoId = null;
  }
  
  formContainer.classList.add("ativo");
  document.getElementById("nomeMaterial").focus();
}

function fecharFormulario() {
  const formContainer = document.getElementById("formContainer");
  if (formContainer) {
    formContainer.classList.remove("ativo");
  }
  editandoId = null;
}

// ==================== SALVAR MATERIAL ====================
async function salvarMaterial() {
  const nome = document.getElementById("nomeMaterial").value.trim();
  const fabricante = document.getElementById("fabricante").value.trim();
  const loteOriginal = document.getElementById("loteOriginal").value.trim();
  const dataFabricacao = document.getElementById("dataFabricacao").value;
  const classificacao = document.getElementById("classificacao").value;
  const ciclosMaximos = parseInt(document.getElementById("ciclosMaximos").value) || null;
  const vidaUtilDias = parseInt(document.getElementById("vidaUtilDias").value) || null;
  const usoUnico = document.getElementById("usoUnico").checked;
  const descricao = document.getElementById("descricao").value.trim();
  
  if (!nome) {
    alert("❌ O nome do material é obrigatório!");
    return;
  }
  
  if (!editandoId) {
    for (let id in materiais) {
      if (materiais[id].nome && materiais[id].nome.toLowerCase() === nome.toLowerCase()) {
        alert(`❌ Já existe um material cadastrado com o nome "${nome}"!`);
        return;
      }
    }
  }
  
  const materialData = {
    nome: nome,
    fabricante: fabricante || null,
    loteOriginal: loteOriginal || null,
    dataFabricacao: dataFabricacao || null,
    classificacao: classificacao,
    ciclosMaximos: ciclosMaximos,
    vidaUtilDias: vidaUtilDias,
    usoUnico: usoUnico,
    descricao: descricao || null,
    ativo: true,
    dataAtualizacao: Date.now()
  };
  
  if (!editandoId) {
    materialData.dataCadastro = Date.now();
  }
  
  try {
    if (editandoId) {
      await update(ref(db, `materiais_cadastrados/${editandoId}`), materialData);
      alert(`✅ Material "${nome}" atualizado com sucesso!`);
    } else {
      const novoRef = push(ref(db, "materiais_cadastrados"));
      await set(novoRef, materialData);
      materiais[novoRef.key] = materialData;
      alert(`✅ Material "${nome}" cadastrado com sucesso!`);
      
      // Atualizar autocomplete
      await atualizarAutocomplete();
    }
    
    fecharFormulario();
    await carregarMateriais();
  } catch (error) {
    console.error("Erro ao salvar material:", error);
    alert("❌ Erro ao salvar material. Tente novamente.");
  }
}

// ==================== ATUALIZAR AUTOCOMPLETE ====================
async function atualizarAutocomplete() {
  try {
    const snap = await get(ref(db, "materiais_cadastrados"));
    const materiaisAtivos = snap.val() || {};
    
    const materiaisNomes = [];
    for (let id in materiaisAtivos) {
      if (materiaisAtivos[id].ativo !== false) {
        materiaisNomes.push(materiaisAtivos[id].nome);
      }
    }
    
    materiaisNomes.sort();
    
    // Atualizar localStorage para o autocomplete
    localStorage.setItem("materiais_cadastrados", JSON.stringify(materiaisNomes));
    console.log(`✅ Autocomplete atualizado com ${materiaisNomes.length} materiais`);
  } catch (error) {
    console.error("Erro ao atualizar autocomplete:", error);
  }
}

// ==================== EDITAR MATERIAL ====================
window.editarMaterial = function(id) {
  console.log("Editando material ID:", id);
  const material = materiais[id];
  if (material) {
    // Passa o ID separadamente e faz uma cópia do material com o ID
    abrirFormulario(true, { ...material, id: id });
  } else {
    console.error("Material não encontrado:", id);
  }
};

// ==================== INATIVAR MATERIAL ====================
window.inativarMaterial = async function(id) {
  const material = materiais[id];
  if (!material) return;
  
  if (confirm(`⚠️ ATENÇÃO! ⚠️\n\nVocê está prestes a INATIVAR o material:\n📦 ${material.nome}\n\nDeseja continuar?`)) {
    try {
      await update(ref(db, `materiais_cadastrados/${id}`), {
        ativo: false,
        dataInativacao: Date.now(),
        inativadoPor: auth.currentUser?.email
      });
      alert(`✅ Material "${material.nome}" inativado com sucesso!`);
      await atualizarAutocomplete();
      await carregarMateriais();
    } catch (error) {
      console.error("Erro ao inativar material:", error);
      alert("❌ Erro ao inativar material");
    }
  }
};

// ==================== REATIVAR MATERIAL ====================
window.reativarMaterial = async function(id) {
  const material = materiais[id];
  if (!material) return;
  
  if (confirm(`Deseja REATIVAR o material:\n📦 ${material.nome}?`)) {
    try {
      await update(ref(db, `materiais_cadastrados/${id}`), {
        ativo: true,
        dataInativacao: null,
        inativadoPor: null
      });
      alert(`✅ Material "${material.nome}" reativado com sucesso!`);
      await atualizarAutocomplete();
      await carregarMateriais();
    } catch (error) {
      console.error("Erro ao reativar material:", error);
      alert("❌ Erro ao reativar material");
    }
  }
};

// ==================== EXCLUIR MATERIAL PERMANENTEMENTE ====================
window.excluirMaterial = async function(id) {
  const material = materiais[id];
  if (!material) return;
  
  // Confirmação mais rigorosa para exclusão permanente
  const confirmacao1 = confirm(`⚠️ ATENÇÃO! EXCLUSÃO PERMANENTE! ⚠️\n\nVocê está prestes a EXCLUIR PERMANENTEMENTE o material:\n📦 ${material.nome}\n\n⚠️ ESTA AÇÃO NÃO PODE SER DESFEITA!\n\nDeseja continuar?`);
  
  if (!confirmacao1) return;
  
  const confirmacao2 = confirm(`⚠️ CONFIRMAÇÃO FINAL ⚠️\n\nTem certeza que deseja EXCLUIR PERMANENTEMENTE o material "${material.nome}"?\n\nEsta ação removerá todos os dados relacionados e NÃO poderá ser revertida.`);
  
  if (!confirmacao2) return;
  
  try {
    // Verificar se o material está sendo usado em algum kit ativo
    const kitsSnap = await get(ref(db, "kits"));
    const kits = kitsSnap.val() || {};
    let emUso = false;
    let kitsUsando = [];
    
    for (let kitId in kits) {
      const kit = kits[kitId];
      if (kit.materiais && Array.isArray(kit.materiais)) {
        // Verificar se este material está no kit
        const materialEncontrado = kit.materiais.some(item => {
          // Se item for string (nome do material)
          if (typeof item === 'string') {
            return item === material.nome;
          }
          // Se item for objeto com nome
          if (item && item.nome) {
            return item.nome === material.nome;
          }
          return false;
        });
        
        if (materialEncontrado) {
          emUso = true;
          kitsUsando.push(kit.nome || kitId);
        }
      }
    }
    
    if (emUso) {
      alert(`❌ Não é possível excluir o material "${material.nome}" pois ele está sendo utilizado nos seguintes kits:\n\n${kitsUsando.join('\n')}\n\nInative ou remova o material dos kits primeiro.`);
      return;
    }
    
    // Excluir permanentemente
    await remove(ref(db, `materiais_cadastrados/${id}`));
    alert(`✅ Material "${material.nome}" foi EXCLUÍDO PERMANENTEMENTE com sucesso!`);
    
    // Atualizar autocomplete
    await atualizarAutocomplete();
    
    // Recarregar lista
    await carregarMateriais();
    
  } catch (error) {
    console.error("Erro ao excluir material:", error);
    alert("❌ Erro ao excluir material. Verifique se ele não está sendo usado em nenhum kit ou movimento.");
  }
};

// ==================== HISTÓRICO DO MATERIAL ====================
window.verHistoricoMaterial = async function(id) {
  const material = materiais[id];
  if (!material) return;
  
  let historico = `📋 HISTÓRICO DO MATERIAL\n`;
  historico += `═══════════════════════════════\n\n`;
  historico += `📦 Nome: ${material.nome}\n`;
  historico += `🏷️ Classificação: ${material.classificacao}\n`;
  historico += `🏭 Fabricante: ${material.fabricante || "N/A"}\n`;
  historico += `📦 Lote original: ${material.loteOriginal || "N/A"}\n`;
  historico += `📅 Data cadastro: ${formatarData(material.dataCadastro) || "N/A"}\n`;
  historico += `🔄 Ciclos máximos: ${material.ciclosMaximos || "N/A"}\n`;
  historico += `📆 Validade embalagem: ${material.vidaUtilDias || "N/A"} dias\n`;
  historico += `⚠️ Uso único: ${material.usoUnico ? "SIM" : "NÃO"}\n`;
  historico += `📝 Descrição: ${material.descricao || "N/A"}\n`;
  historico += `\n📊 Status: ${material.ativo !== false ? "ATIVO" : "INATIVO"}`;
  
  if (material.ativo === false) {
    historico += `\n📅 Inativado em: ${formatarData(material.dataInativacao) || "N/A"}`;
    historico += `\n👤 Inativado por: ${material.inativadoPor || "N/A"}`;
  }
  
  alert(historico);
};

// ==================== EXPORTAR MATERIAIS PARA AUTCOMPLETE ====================
window.exportarMateriaisParaAutocomplete = async function() {
  await atualizarAutocomplete();
  alert(`✅ Materiais exportados para autocomplete!\n\nOs materiais ativos agora estão disponíveis no campo de busca.`);
};

// ==================== EVENTOS ====================
document.getElementById("btnNovoMaterial")?.addEventListener("click", () => abrirFormulario(false));
document.getElementById("btnCancelar")?.addEventListener("click", fecharFormulario);
document.getElementById("btnSalvar")?.addEventListener("click", salvarMaterial);

document.getElementById("pesquisaMaterial")?.addEventListener("input", () => aplicarFiltros());
document.getElementById("filtroClassificacao")?.addEventListener("change", () => aplicarFiltros());
document.getElementById("filtroStatus")?.addEventListener("change", () => aplicarFiltros());

// ==================== AUTH STATE ====================
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "login.html";
    return;
  }
  
  const isActive = await verificarUsuarioAtivo(user);
  if (!isActive) {
    window.location.href = "login.html";
    return;
  }
  
  const snap = await get(ref(db, `usuarios/${user.uid}`));
  const dados = snap.val();
  
  const nomeSpan = document.getElementById("nomeUsuario");
  if (nomeSpan) nomeSpan.textContent = dados?.nome || user.email;
  isAdmin = dados?.permissao === "admin";
  
  const btnUsuarios = document.getElementById("btnUsuarios");
  if (isAdmin && btnUsuarios) {
    btnUsuarios.style.display = "inline-block";
  }
  
  await carregarMateriais();
  await atualizarAutocomplete();
});

document.getElementById("btnUsuarios")?.addEventListener("click", () => {
  window.location.href = "usuarios.html";
});

document.getElementById("btnLimparFiltros")?.addEventListener("click", () => {
  document.getElementById("pesquisaMaterial").value = "";
  document.getElementById("filtroClassificacao").value = "";
  document.getElementById("filtroStatus").value = "";

  aplicarFiltros();
});

// ==================== DROPDOWN DO PERFIL ====================
const usuarioMenu = document.getElementById("usuarioMenu");
const dropdown = document.getElementById("dropdownMenu");

if (usuarioMenu && dropdown) {
  usuarioMenu.addEventListener("click", (e) => {
    e.stopPropagation();
    dropdown.classList.toggle("show");
  });

  document.addEventListener("click", () => {
    dropdown.classList.remove("show");
  });

  dropdown.addEventListener("click", (e) => {
    e.stopPropagation();
  });
}

// ==================== LOGOUT ====================
document.getElementById("logout")?.addEventListener("click", async () => {
  try {
    await logout();
    window.location.href = "login.html";
  } catch (error) {
    console.error("Erro ao fazer logout:", error);
    alert("Erro ao sair. Tente novamente.");
  }
});