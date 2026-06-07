# 🏥 Sistema de Controle de Materiais – CME

Sistema web desenvolvido para **controle do fluxo de materiais hospitalares** dentro de uma **Central de Material e Esterilização (CME)**.

O objetivo é permitir que equipes acompanhem em tempo real **em qual etapa do processamento cada material se encontra**, reduzindo erros e melhorando a rastreabilidade.

---

# 🎯 Objetivo do Sistema

Hospitais frequentemente utilizam controles manuais ou planilhas para acompanhar materiais da CME.

Este sistema permite:

* rastrear materiais por **lote**
* acompanhar o **fluxo de processamento**
* visualizar materiais por **etapa**
* controlar **usuários e permissões**
* reduzir erros operacionais

---

# ⚙️ Tecnologias Utilizadas

* **HTML**
* **JavaScript (ES Modules)**
* **Firebase Authentication**
* **Firebase Realtime Database**

Arquitetura **100% client-side**, sem backend próprio.

---

# 🧭 Fluxo Operacional da CME

O sistema segue o fluxo padrão de processamento:

```mermaid
flowchart LR

A[Conferência] --> B[Lavagem]
B --> C[Desinfecção]
C --> D[Área de Preparo]
D --> E[Arsenal]
```

Cada material percorre essas etapas até retornar ao estoque esterilizado.

---

# 🧑‍⚕️ Fluxo do Usuário no Sistema

```mermaid
flowchart TD

Login[Tela de Login] --> Auth{Usuário autenticado?}

Auth -->|Não| Login
Auth -->|Sim| Painel[Painel de Materiais]

Painel --> Criar[Cadastrar Material]
Painel --> Alterar[Alterar Status]
Painel --> Pesquisar[Pesquisar Material]

Alterar --> Atualiza[Atualiza Banco Firebase]

Criar --> Atualiza
```

---

# 🧱 Arquitetura do Sistema

```mermaid
flowchart LR

User[Usuário]

User --> Frontend[Interface Web]

Frontend --> Auth[Firebase Authentication]

Frontend --> DB[Firebase Realtime Database]

DB --> Frontend
```

O sistema não possui servidor intermediário.

Todo acesso ocorre diretamente entre:

* navegador
* Firebase

---

# 🗄 Estrutura do Banco de Dados

```mermaid
erDiagram

USUARIOS {
string uid
string email
string nome
string setor
string permissao
}

MATERIAIS {
string id
string descricao
string lote
string status
string dataCriacao
}

USUARIOS ||--o{ MATERIAIS : gerencia
```

---

# 📦 Estrutura dos Materiais

Cada material contém:

```
descricao
lote
status
dataCriacao
```

Exemplo no banco:

```
materiais
 └── -Nxyz123
      ├ descricao: "Pinça Cirúrgica"
      ├ lote: "L123"
      └ status: "lavagem"
```

---

# 👥 Controle de Usuários

Existem dois tipos de usuários:

| Permissão | Função                                 |
| --------- | -------------------------------------- |
| Admin     | Gerenciar usuários e excluir materiais |
| Usuário   | Atualizar status e editar lote         |

---

# 🖥 Interface do Sistema (Wireframe)

Layout do painel principal:

```mermaid
flowchart LR

subgraph Painel CME

A[Conferência]
B[Lavagem]
C[Desinfecção]
D[Área de Preparo]
E[Arsenal]

end

A --> B
B --> C
C --> D
D --> E
```

Cada coluna contém cartões representando materiais.

Exemplo:

```
CONFERÊNCIA        LAVAGEM

Pinça L123         Tesoura L888
Pinça L124
```

---

# 🔍 Sistema de Pesquisa

O campo de busca permite localizar materiais por:

* número do lote
* descrição

A pesquisa ocorre **instantaneamente na interface**, sem nova consulta ao banco.

---

# 📁 Estrutura do Projeto

```
/public

index.html
login.html
usuarios.html

/scripts

firebase.js
auth.js
crud.js
```

### Arquivos principais

**index.html**
Painel principal do sistema.

**login.html**
Tela de autenticação.

**firebase.js**
Configuração do Firebase.

**auth.js**
Funções de login e recuperação de senha.

**crud.js**
Operações de materiais no banco.

---

# 🚀 Instalação

1️⃣ Criar um projeto no **Firebase**

Ativar:

* Authentication (Email / Password)
* Realtime Database

---

2️⃣ Configurar credenciais no arquivo:

```
firebase.js
```

Exemplo:

```
const firebaseConfig = {
apiKey: "...",
authDomain: "...",
databaseURL: "...",
projectId: "...",
};
```

---

3️⃣ Rodar o projeto

Abrir com servidor local.

Exemplo:

```
VSCode Live Server
```

ou

```
python -m http.server
```

---

# 🔒 Regras de Segurança (Firebase)

Exemplo básico:

```
materiais
 leitura: usuários autenticados
 escrita: usuários autenticados

usuarios
 leitura: admin
 escrita: admin
```

---

# 📈 Melhorias Futuras

Possíveis evoluções:

* arrastar materiais entre colunas (drag and drop)
* histórico de movimentação
* registro de responsável por etapa
* dashboard com estatísticas
* alertas de atraso no processamento

---

# 📊 Benefícios do Sistema

✔ rastreabilidade de materiais
✔ controle visual do fluxo da CME
✔ redução de erros humanos
✔ acesso em tempo real
✔ fácil implantação (cloud)

---

# 📄 Licença

Projeto desenvolvido para uso em **controle hospitalar de materiais da CME**.
