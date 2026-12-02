# Sistema de Gestão de Aluguer de Andaimes e Cofragem — Protótipo

Protótipo navegável para demonstração ao cliente, feito com base no documento
*Levantamento de Requisitos v1.0* (Nov 2026) e nas alterações pedidas depois:
vários armazéns independentes e o sistema dividido em **Balcão** e **Armazém**.
Feito em HTML, CSS e JavaScript, sem dependências nem servidor.

**Versão online:** https://machaieie.github.io/Aluguer_Andaimes/

## Como funciona (fluxo de uma ferragem)

**Balcão**
1. O interessado pede preço: regista-se a **cotação** só com o nome. O armazém de
   levantamento é, por omissão, o armazém onde a cotação é feita, mas pode escolher-se outro.
2. Se o cliente aceitar, a cotação é **aprovada**: o interessado passa a cliente
   (particular ou empresa) e escolhe-se a obra.
3. Imprime-se a **proforma** para o cliente pagar.
4. Ao **registar o pagamento**, a cotação passa a **fatura**, o material fica reservado
   no armazém de levantamento e o cliente recebe um **talão com senha** (ex.: `MC-004`).

**Armazém**
5. O cliente aparece na **fila de levantamento** do armazém. Pode ser procurado pelo
   número da proforma, da fatura, pela senha ou pelo nome.
6. O apontador **chama o cliente**: a senha e o nome aparecem no **ecrã de chamada**
   (para um televisor) e são ditos em voz alta.
7. O apontador **entrega o material**: sai a guia de entrega em duas vias e o stock do armazém baixa.
8. Na **devolução**, regista as peças devolvidas, danificadas e perdidas. O sistema faz o
   acerto pelos dias reais e emite a fatura de acerto. O material devolvido entra no
   stock do armazém que o recebe.

## Armazéns

| Sigla | Armazém | Local |
|-------|---------|-------|
| MC | Armazém da Machava | Maputo |
| MT | Armazém da Matola | Matola |
| XX | Armazém de Xai-Xai | Gaza |

Cada armazém tem o seu stock, a sua fila e os seus utilizadores. A tela **Stock** mostra,
para cada artigo, o total do armazém, o que está em obras, no armazém, reservado e
disponível, e uma tabela com o total de cada artigo em cada armazém.

## Utilizadores de demonstração

| Perfil        | Utilizador         | Palavra-passe | Armazém |
|---------------|--------------------|---------------|---------|
| Administrador | `admin`            | `admin123`    | Todos (escolhe no menu) |
| Balcão        | `balcao`           | `balcao123`   | Machava |
| Apontador     | `apontador`        | `apont123`    | Machava |
| Balcão        | `balcao.matola`    | `balcao123`   | Matola |
| Apontador     | `apontador.matola` | `apont123`    | Matola |

No primeiro login de cada utilizador abre um tutorial que explica cada tela.
Para o rever, use o botão **Tutorial** no menu.

**Sugestão para a demonstração:** abra duas janelas do navegador. Numa, entre como
`balcao` e registe o pagamento da cotação do Pedro Langa. Na outra, entre como
`apontador` e abra o ecrã de chamada: o cliente aparece na fila e pode ser chamado.

## O que o protótipo cobre

- Inventário de artigos por categoria e medida, com stock por armazém (RF01–RF04)
- Cotações só com o nome; o interessado passa a cliente quando a cotação é aprovada (RF05–RF06)
- Clientes particulares e empresas, cada um com várias obras independentes (RF07–RF09)
- Guias de entrega e devolução impressas em duas vias (RF10–RF14)
- Mapa de movimentos e inventário de cada obra (RF15–RF18)
- Faturação por obra, sem IVA, com acerto pelos dias reais na devolução (RF19–RF25)
- Danos e perdas na devolução (RF26–RF27)
- Relatórios por período, cliente, obra e armazém (RF28–RF29)
- Vários armazéns, Balcão e Armazém separados, pagamento, senha, fila e ecrã de chamada

Os dados ficam guardados no navegador (`localStorage`). Para voltar aos dados
iniciais: **Configurações → Repor dados de exemplo**.

## Abrir no computador

Abra o `index.html` no navegador, com duplo clique. Não precisa de instalar nada.

## Testes

Os testes verificam as regras de negócio: contagem de dias, stock por armazém,
reservas, senhas, pagamento, entrega, acerto por lote, devolução noutro armazém,
danos e perdas, e as permissões de cada perfil.

```bash
npm test
```

É preciso o Node.js 18 ou mais recente. Não há pacotes para instalar.

## Publicação automática (GitHub Actions)

O ficheiro `.github/workflows/deploy.yml` faz o seguinte:

1. Em cada **push** ou **pull request**: verifica a sintaxe do `app.js` e corre os testes.
2. Em cada **push para o ramo `main`**, se os testes passarem: publica o site no GitHub Pages.

Se algum teste falhar, o site não é actualizado.

## Estrutura

```
index.html                    Estrutura da página e ecrã de login
styles.css                    Aspecto visual (tema claro e escuro, telemóvel, impressão, ecrã de chamada)
app.js                        Dados, regras de negócio, telas e tutorial
tests/regras.test.js          Testes das regras de negócio
.github/workflows/deploy.yml  Testes e publicação automática
```
