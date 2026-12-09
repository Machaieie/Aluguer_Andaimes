# MozScaff — Sistema de Gestão de Aluguer de Andaimes e Cofragem (protótipo)

Protótipo navegável para demonstração ao cliente, feito com base no documento
*Levantamento de Requisitos v1.0* (Nov 2026) e nas listas de alterações seguintes.
Feito em HTML, CSS e JavaScript, sem dependências nem servidor.

**Versão online:** https://machaieie.github.io/Aluguer_Andaimes/

## Como funciona (fluxo de uma ferragem)

**Balcão**
1. **Cotação**: não é preciso cadastro (basta o nome), ou parte-se de um cliente já registado.
   O período é em **semanas** (preço semanal) ou em **dias** (preço semanal ÷ 7).
   Cada artigo pode ter **desconto** em %. O **peso** das peças entra como custo de transporte
   (MT por kg). Ao total soma-se o **IVA de 16%**. A cotação pode ser **editada** até ao pagamento.
2. **Aprovação**: o interessado passa a cliente (com **ID**, ex.: `CL-0005`) e escolhe-se a obra.
3. **Proforma** para o cliente pagar, com a conta bancária da empresa.
4. **Pagamento**: a cotação passa a **fatura**, o material fica reservado e o cliente recebe
   um **talão com senha** (ex.: `MP-004`).

**Armazém**
5. O cliente aparece na **fila de levantamento** e é **chamado** pelo nome (ecrã de chamada).
6. **Entrega**: guia em duas vias, com a descrição de cada peça.
7. **Devolução**: peças devolvidas, danificadas e perdidas, com descrição. O sistema compara
   os dias em obra com os dias já pagos e emite a **fatura de acerto** (ou um crédito).

**Faturação mensal por obra**
8. No fim de cada período sai **uma fatura por obra**, pelos dias de aluguer ainda não cobrados:
   artigo × quantidade × dias em obra (sem o dia de levantamento nem o de devolução), com as
   devoluções parciais ligadas às entregas correspondentes, os dias já pagos na cotação
   descontados e os dias pagos e não usados devolvidos como crédito.
   O ciclo é configurável: **mês civil** (padrão) ou **dia 26 a 25**. Cada obra guarda a data até
   onde foi faturada, por isso não sai uma segunda fatura para a mesma obra e período. Também se
   pode emitir uma **fatura individual** para uma obra. Cada fatura mostra o **período cobrado**.

## Guias, movimentos e stock

- As guias têm estado: **Rascunho** (editável, não conta), **Confirmada** (conta nos saldos e no
  stock) e **Anulada** (deixa de contar, mas o registo fica).
- Uma guia confirmada pode ser **corrigida** com um motivo: a versão anterior fica guardada e os
  saldos e o stock são recalculados.
- **Saldos, stock e faturação são calculados a partir das guias confirmadas** (movimentos).
- Uma **devolução pode ser maior do que o saldo** da obra: o saldo fica negativo e só entra no
  armazém o que foi recebido, com o material **bom** e o **danificado** separados.
- **Guias do livro físico**: lançam-se com o número e a data originais e ficam marcadas como
  lançamento histórico.
- Cada guia imprime-se numa **folha própria** (1 ou 2 vias). O conjunto de guias imprime-se com
  **uma guia por página**. Na guia, a coluna chama-se "Descrição" e a assinatura é do "Segurança".
- **Histórico de movimentos**: todas as entregas e devoluções por ordem de data, com o saldo da
  obra, filtros por cliente, obra, artigo e período, e impressão.
- **Inventário**: impressão com artigos, códigos, descrições, bom, danificado, em obras e total.

## Utilizadores de demonstração

| Perfil        | Utilizador  | Palavra-passe | Pode |
|---------------|-------------|---------------|------|
| Administrador | `admin`     | `admin123`    | Tudo, incluindo preços, armazéns e utilizadores |
| Balcão        | `balcao`    | `balcao123`   | Cotações, descontos, clientes, pagamentos, faturas, relatórios |
| Apontador     | `apontador` | `apont123`    | Fila, chamada, entregas, devoluções, clientes |

Todos os utilizadores podem registar e editar clientes. Só o administrador altera preços.
No primeiro login de cada utilizador abre um tutorial. Para o rever, use o botão **Tutorial**.

## Armazém

O sistema está configurado com um armazém, **Maputo**, por isso não aparece a escolha de
armazém. O nome muda-se em **Configurações**. Se for criado outro armazém, a escolha de
armazém volta a aparecer nas cotações, no stock e nos relatórios.

## O que o protótipo cobre

- Artigos por categoria e medida, com preço por semana, peso e stock (RF01–RF04)
- Cotações sem cadastro ou ligadas a cliente, editáveis, com desconto, peso e IVA (RF05–RF06)
- Clientes particulares e empresas, com ID, histórico de nomes e várias obras (RF07–RF09)
- Guias de entrega e devolução em duas vias, com descrição das peças; lista de guias por datas para imprimir (RF10–RF14)
- Mapa de movimentos e inventário de cada obra, com "pago até" (RF15–RF18)
- Faturação por obra com IVA 16%, período cobrado, conta bancária na fatura, pagamento das faturas (RF19–RF25)
- Danos e perdas na devolução (RF26–RF27)
- Relatórios por período de faturação, cliente e obra (RF28–RF29)
- Faturação mensal automática por obra, e fatura individual

## Pontos a confirmar com o cliente

Estão aplicados no protótipo, mas dependem de confirmação:

- **IVA de 16%** em todas as faturas.
- **Desconto por peça**, em percentagem, dado no balcão.
- **Peso na fórmula do preço**: hoje entra como custo de transporte por kg (1,50 MT/kg).
- **Só o administrador altera tarifas.**

Decisões tomadas no protótipo que também convém confirmar:

- Uma guia corrigida depois de a obra ser faturada não altera as faturas já emitidas.
- Uma guia do livro com data anterior à última faturação da obra entra nos saldos, mas os dias
  anteriores não são faturados automaticamente.
- O stock inicial conta como material bom que já estava no armazém antes das guias do livro.
- A cotação paga no balcão continua a cobrar os dias previstos à cabeça; a fatura mensal só
  cobra os dias seguintes (ou devolve como crédito os dias não usados).

Os dados ficam guardados no navegador (`localStorage`). Para voltar aos dados
iniciais: **Configurações → Repor dados de exemplo**.

## Abrir no computador

Abra o `index.html` no navegador, com duplo clique. Não precisa de instalar nada.

## Testes

Os testes verificam as regras de negócio: preços, desconto, peso, IVA, edição da cotação,
pagamento, guias em rascunho e confirmadas, correcção com versões, anulação, devolução parcial
e acima do saldo, stock bom e danificado, guias do livro, ciclo de faturação, faturação por obra
e individual sem duplicados, processamento automático, ID do cliente e permissões.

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
