// Script do popup da extensão (versão otimizada)

(function() {
    'use strict';

    // Elementos do DOM
    const salesListTextarea = document.getElementById('salesList');
    const startBtn = document.getElementById('startBtn');
    const clearBtn = document.getElementById('clearBtn');
    const statusSection = document.getElementById('statusSection');
    const statusText = document.getElementById('statusText');
    const progressFill = document.getElementById('progressFill');
    const resultsSection = document.getElementById('resultsSection');
    const resultsList = document.getElementById('resultsList');
    const summary = document.getElementById('summary');
    const exportBtn = document.getElementById('exportBtn');
    const exportLossBtn = document.getElementById('exportLossBtn'); // Novo botão
    const exportTsvBtn = document.getElementById('exportTsvBtn'); // Novo botão TSV
    const retryBtn = document.getElementById('retryBtn');
    const actionButtons = document.getElementById('actionButtons');

    let allResults = [];
    const RESULTS_KEY = 'allResults'; // Chave para salvar os resultados
    let isProcessing = false;
    let startTime = null;

    // Extrai números de vendas do texto
    function extractSaleNumbers(text) {
        const numbers = text.match(/\b\d{16}\b/g);
        if (!numbers) return [];
        
        return [...new Set(numbers)];
    }

    // Formata o resultado para exibição
    function formatResult(result) {
        if (!result.success) {
            return {
                type: 'erro',
                html: `
                    <div class="result-number">→ ${result.saleNumber || 'Desconhecido'}</div>
                    <div class="result-value">Erro: ${result.error || 'Erro desconhecido'}</div>
                `,
                value: null
            };
        }

        const value = result.numericValue;
        let type = 'ok';
        let classification = 'ok';

        if (value === null || value === undefined) {
            type = 'erro';
            classification = 'erro ao processar';
        } else if (value < 0) {
            // Valor negativo - verifica se há dados de billing
            if (result.billingCheck && result.billingCheck.checked) {
                if (result.billingCheck.isZero) {
                    // Faturamento zerado - na verdade está OK
                    type = 'ok';
                    classification = 'zerado (faturamento OK)';
                } else {
                    // Prejuízo real confirmado
                    type = 'prejuizo';
                    classification = 'prejuízo real';
                }
            } else {
                // Sem verificação de billing - possível prejuízo
                type = 'prejuizo';
                classification = 'possível prejuízo';
            }
        } else if (result.returnClaimStatus !== 'NENHUM') {
            // Devolução ou Reclamação em andamento é NEUTRO (Cinza)
            type = 'neutro';
            classification = result.returnClaimStatus.toLowerCase().replace('_', ' ');
        } else if (result.reputationStatus === 'AFETADA') {
            // Reputação AFETADA é VERIFICAR (Amarelo)
            type = 'verificar';
            classification = 'verificar (reputação afetada)';
        } else if (result.reputationStatus === 'NÃO AFETADA' && result.moneyAvailability === 'NÃO DISPONÍVEL') {
            // Reputação OK, mas Dinheiro INDISPONÍVEL é VERIFICAR (Amarelo)
            type = 'verificar';
            classification = 'verificar (dinheiro indisponível)';
        } else {
            // Se não caiu em nenhuma regra de VERIFICAR/ERRO/NEUTRO, é OK (Verde)
            type = 'ok';
            classification = value === 0 ? 'tudo ok' : 'ok';
        }

        // Formata o status de reputação
        const reputationStatus = result.reputationStatus || 'DESCONHECIDO';
        const reputationClass = reputationStatus === 'AFETADA' ? 'reputation-affected' : 'reputation-ok';
        const reputationEmoji = reputationStatus === 'AFETADA' ? '⚠️' : '✅';
        
        // Formata o status de disponibilidade de dinheiro
        const moneyAvailability = result.moneyAvailability || 'DESCONHECIDO';
        const moneyClass = moneyAvailability === 'NÃO DISPONÍVEL' ? 'money-unavailable' : 'money-available';
        const moneyEmoji = moneyAvailability === 'NÃO DISPONÍVEL' ? '🚫' : '💵';
        
        // Monta o HTML com status de dinheiro apenas para valores positivos
        let moneyHtml = '';
        if (value !== null && value > 0) {
            moneyHtml = `<div class="result-money ${moneyClass}">${moneyEmoji} <strong>Dinheiro: ${moneyAvailability}</strong></div>`;
        }
        
        // Adiciona informação de billing se disponível
        let billingHtml = '';
        if (result.billingCheck && result.billingCheck.checked) {
            billingHtml = ` - Faturamento: ${result.billingCheck.resultFormatted}`;
        } else if (result.billingCheck && !result.billingCheck.checked) {
            billingHtml = ` - Faturamento: Erro ao verificar`;
        }
        
        // Adiciona o link do Mercado Pago se for OK e o link existir
        let mpLinkHtml = '';
        if (type === 'ok' && result.mercadoPagoLink) {
            mpLinkHtml = `<a href="${result.mercadoPagoLink}" target="_blank" style="color: #3483FA; font-size: 12px; font-weight: 600; margin-left: 10px;">Ir para o Mercado Pago</a>`;
        }
        
        return {
            type: type,
            html: `
                <div class="result-number">→ ${result.saleNumber} - fechamento: ${result.totalValue} - ${classification}${billingHtml}</div>
                <div class="result-status">(${result.status})</div>
                <div style="display: flex; align-items: center; margin-top: 5px;">
                    <div class="result-reputation ${reputationClass}">${reputationEmoji} <strong>Reputação: ${reputationStatus}</strong></div>
                    ${moneyHtml}
                    ${mpLinkHtml}
                </div>
            `,
            value: value,
            reputationStatus: reputationStatus,
            moneyAvailability: moneyAvailability,
            mercadoPagoLink: result.mercadoPagoLink, // Inclui o link para exportação
            totalValue: result.totalValue, // Inclui o valor total para exportação
            status: result.status, // Inclui o status para exportação
            classification: classification // Inclui a classificação para exportação
        };
    }

    // Formata tempo decorrido
    function formatElapsedTime(ms) {
        const seconds = Math.floor(ms / 1000);
        const minutes = Math.floor(seconds / 60);
        const remainingSeconds = seconds % 60;
        
        if (minutes > 0) {
            return `${minutes}m ${remainingSeconds}s`;
        }
        return `${seconds}s`;
    }

    // Calcula tempo estimado restante
    function estimateRemainingTime(processed, total, elapsedMs) {
        if (processed === 0) return 'Calculando...';
        
        const avgTimePerSale = elapsedMs / processed;
        const remaining = total - processed;
        const estimatedMs = remaining * avgTimePerSale;
        
        return formatElapsedTime(estimatedMs);
    }

    // Atualiza a exibição dos resultados
    function updateResults() {
        resultsList.innerHTML = '';
        
        let okCount = 0;
        let verificarCount = 0;
        let erroCount = 0;
        let prejuizoCount = 0;

        const prejuizoResults = [];
        const verificarResults = [];
        const okResults = [];
        const erroResults = [];
        const neutroResults = [];

        // Mapeia os resultados brutos para os resultados formatados para exibição
        const formattedResults = allResults.map(result => {
            const formatted = formatResult(result);
            
            // Adiciona a classificação e o valor numérico ao resultado original para facilitar a exportação
            result.type = formatted.type;
            result.classification = formatted.classification;
            result.numericValue = formatted.value;
            result.totalValue = result.totalValue; // Garante que totalValue está no objeto de resultado
            result.status = result.status; // Garante que status está no objeto de resultado
            
            return formatted;
        });

        formattedResults.forEach(formatted => {
            if (formatted.type === 'prejuizo') {
                prejuizoResults.push(formatted);
                prejuizoCount++;
            } else if (formatted.type === 'verificar') {
                verificarResults.push(formatted);
                verificarCount++;
            } else if (formatted.type === 'ok') {
                okResults.push(formatted);
                okCount++;
            } else if (formatted.type === 'neutro') {
                neutroResults.push(formatted);
            } else {
                erroResults.push(formatted);
                erroCount++;
            }
        });

        // Exibe primeiro as vendas com POSSÍVEL PREJUÍZO (Vermelho)
        if (prejuizoResults.length > 0) {
            const header = document.createElement('h4');
            header.textContent = '❌ POSSÍVEL PREJUÍZO:';
            header.style.cssText = 'color: #DC3545; margin-bottom: 10px; font-size: 14px;';
            resultsList.appendChild(header);

            prejuizoResults.forEach(formatted => {
                const div = document.createElement('div');
                div.className = `result-item ${formatted.type}`;
                div.innerHTML = formatted.html;
                resultsList.appendChild(div);
            });
        }

        // Depois as vendas para verificar (Amarelo)
        if (verificarResults.length > 0) {
            const header = document.createElement('h4');
            header.textContent = '⚠️ Vendas para VERIFICAR:';
            header.style.cssText = 'color: #FF8C00; margin-bottom: 10px; font-size: 14px;';
            resultsList.appendChild(header);

            verificarResults.forEach(formatted => {
                const div = document.createElement('div');
                div.className = `result-item ${formatted.type}`;
                div.innerHTML = formatted.html;
                resultsList.appendChild(div);
            });
        }

        // Depois as vendas em andamento (Cinza)
        if (neutroResults.length > 0) {
            const header = document.createElement('h4');
            header.textContent = '⚪ Vendas em Andamento (Devolução/Reclamação):';
            header.style.cssText = 'color: #6c757d; margin: 20px 0 10px 0; font-size: 14px;';
            resultsList.appendChild(header);

            neutroResults.forEach(formatted => {
                const div = document.createElement('div');
                div.className = `result-item ${formatted.type}`;
                div.innerHTML = formatted.html;
                resultsList.appendChild(div);
            });
        }

        // Depois as vendas OK (Verde)
        if (okResults.length > 0) {
            const header = document.createElement('h4');
            header.textContent = '✅ Vendas OK:';
            header.style.cssText = 'color: #00A650; margin: 20px 0 10px 0; font-size: 14px;';
            resultsList.appendChild(header);

            okResults.forEach(formatted => {
                const div = document.createElement('div');
                div.className = `result-item ${formatted.type}`;
                div.innerHTML = formatted.html;
                resultsList.appendChild(div);
            });
        }

        // Por último os erros
        if (erroResults.length > 0) {
            const header = document.createElement('h4');
            header.textContent = '❌ Erros:';
            header.style.cssText = 'color: #DC3545; margin: 20px 0 10px 0; font-size: 14px;';
            resultsList.appendChild(header);

            erroResults.forEach(formatted => {
                const div = document.createElement('div');
                div.className = `result-item ${formatted.type}`;
                div.innerHTML = formatted.html;
                resultsList.appendChild(div);
            });
        }

        // Atualiza o resumo
        summary.innerHTML = `
            <div class="summary-item">
                <span>Total processado:</span>
                <span><strong>${allResults.length}</strong></span>
            </div>
            <div class="summary-item">
                <span>✅ Vendas OK:</span>
                <span><strong>${okCount}</strong></span>
            </div>
            <div class="summary-item">
                <span>❌ POSSÍVEL PREJUÍZO:</span>
                <span><strong style="color: #DC3545;">${prejuizoCount}</strong></span>
            </div>
            <div class="summary-item">
                <span>⚠️ Para VERIFICAR:</span>
                <span><strong style="color: #FF8C00;">${verificarCount}</strong></span>
            </div>
            <div class="summary-item">
                <span>⚪ Em Andamento:</span>
                <span><strong>${neutroResults.length}</strong></span>
            </div>
            <div class="summary-item">
                <span>❌ Erros:</span>
                <span><strong>${erroCount}</strong></span>
            </div>
        `;
        summary.style.display = 'block';
        actionButtons.style.display = 'flex';
        
        // Mostra botão de retry apenas se houver erros
        if (erroCount > 0) {
            retryBtn.style.display = 'block';
            retryBtn.textContent = `Revisar Erros (${erroCount})`;
        } else {
            retryBtn.style.display = 'none';
        }
        
        // Mostra o botão de exportação de prejuízo se houver resultados de prejuízo
        if (prejuizoCount > 0) {
            exportLossBtn.style.display = 'block';
        } else {
            exportLossBtn.style.display = 'none';
        }
        
        // Mostra o botão de exportação TSV se houver resultados
        if (allResults.length > 0) {
            exportTsvBtn.style.display = 'block';
        } else {
            exportTsvBtn.style.display = 'none';
        }
    }

    // Inicia o processamento
    async function startProcessing() {
        const text = salesListTextarea.value.trim();
        if (!text) {
            alert('Por favor, cole a lista de números de vendas!');
            return;
        }

        const salesNumbers = extractSaleNumbers(text);
        if (salesNumbers.length === 0) {
            alert('Nenhum número de venda válido encontrado!\nOs números devem ter 16 dígitos.');
            return;
        }

        const confirmMsg = `Encontradas ${salesNumbers.length} vendas.\n\n` +
                          `⚡⚡ MODO ULTRA RÁPIDO ATIVADO:\n` +
                          `• Processamento paralelo (20 abas simultâneas)\n` +
                          `• Tempo estimado: ${Math.ceil(salesNumbers.length / 20 * 0.3)} minutos\n` +
                          `• Botão 'Revisar Erros' disponível se houver falhas\n\n` +
                          `Deseja continuar?`;

        if (!confirm(confirmMsg)) {
            return;
        }

        isProcessing = true;
        allResults = []; // Limpa resultados anteriores
        startTime = Date.now();
        
        // Limpa o storage ao iniciar novo processamento
        chrome.storage.local.remove(RESULTS_KEY);
        
        statusSection.classList.add('active');
        resultsSection.classList.add('active');
        resultsList.innerHTML = '<p style="color: #666; text-align: center;">⚡ Processando em modo rápido...</p>';
        summary.style.display = 'none';
        exportBtn.style.display = 'none';
        exportLossBtn.style.display = 'none'; // Esconde o novo botão
        exportTsvBtn.style.display = 'none'; // Esconde o novo botão TSV
        
        startBtn.disabled = true;
        startBtn.textContent = '⚡ Processando Rápido...';

        chrome.runtime.sendMessage({
            action: 'startProcessing',
            salesList: salesNumbers
        });
    }

    // Para o processamento
    function stopProcessing() {
        isProcessing = false;
        chrome.runtime.sendMessage({ action: 'stopProcessing' });
        startBtn.disabled = false;
        startBtn.textContent = 'Iniciar Verificação';
    }

    // Limpa os campos
    function clearFields() {
        salesListTextarea.value = '';
        statusSection.classList.remove('active');
        resultsSection.classList.remove('active');
        allResults = [];
        progressFill.style.width = '0%';
        statusText.textContent = 'Preparando...';
        actionButtons.style.display = 'none';
        
        // Limpa os resultados salvos
        chrome.storage.local.remove(RESULTS_KEY);
    }

    // Reprocessa apenas as vendas com erro
    function retryErrors() {
        const errorSales = allResults
            .filter(r => !r.success)
            .map(r => r.saleNumber)
            .filter(n => n && n !== 'Desconhecido');
        
        if (errorSales.length === 0) {
            alert('Não há vendas com erro para reprocessar!');
            return;
        }
        
        if (!confirm(`Encontradas ${errorSales.length} vendas com erro.\n\nDeseja reprocessar apenas estas vendas?`)) {
            return;
        }
        
        // Mantém os resultados atuais e remove apenas os erros para reprocessamento
        const successfulResults = allResults.filter(r => r.success);
        allResults = successfulResults; // A lista `allResults` agora contém apenas os sucessos para serem mantidos na tela.
        
        // Reinicia o processamento
        isProcessing = true;
        startTime = Date.now();
        
        statusSection.classList.add('active');
        statusText.innerHTML = '⚡ <strong>Reprocessando vendas com erro...</strong>';
        progressFill.style.width = '0%';
        
        startBtn.disabled = true;
        startBtn.textContent = '⚡ Reprocessando...';
        retryBtn.disabled = true;
        
        chrome.runtime.sendMessage({
            action: 'startProcessing',
            salesList: errorSales
        });
    }

    // Exporta os resultados (versão padrão)
    function exportResults() {
        let text = '================================================================================\n';
        text += 'RESULTADOS DA VERIFICAÇÃO DE VENDAS - MERCADO LIVRE\n';
        text += '================================================================================\n\n';

        // Filtra os resultados usando a propriedade 'type' que foi adicionada em updateResults
        const prejuizo = allResults.filter(r => r.type === 'prejuizo');
        const verificar = allResults.filter(r => r.type === 'verificar');
        const neutro = allResults.filter(r => r.type === 'neutro');
        const ok = allResults.filter(r => r.type === 'ok');
        const erros = allResults.filter(r => r.type === 'erro');

        if (prejuizo.length > 0) {
            text += 'POSSÍVEL PREJUÍZO:\n';
            text += '--------------------------------------------------------------------------------\n';
            prejuizo.forEach(r => {
                const repStatus = r.reputationStatus || 'DESCONHECIDO';
                text += `→ ${r.saleNumber} - fechamento: ${r.totalValue} - ${r.classification}\n`;
                text += `  (${r.status})\n`;
                text += `  **Reputação: ${repStatus}**\n`;
                text += '\n';
            });
            text += '\n';
        }

        if (verificar.length > 0) {
            text += 'VENDAS PARA VERIFICAR:\n';
            text += '--------------------------------------------------------------------------------\n';
            verificar.forEach(r => {
                const repStatus = r.reputationStatus || 'DESCONHECIDO';
                const moneyStatus = r.moneyAvailability || 'DESCONHECIDO';
                text += `→ ${r.saleNumber} - fechamento: ${r.totalValue} - ${r.classification}\n`;
                text += `  (${r.status})\n`;
                text += `  **Reputação: ${repStatus}**\n`;
                if (r.numericValue > 0 && moneyStatus === 'NÃO DISPONÍVEL') {
                    text += `  **Dinheiro: ${moneyStatus}**\n`;
                }
                text += '\n';
            });
            text += '\n';
        }
        
        if (neutro.length > 0) {
            text += 'VENDAS EM ANDAMENTO (Devolução/Reclamação):\n';
            text += '--------------------------------------------------------------------------------\n';
            neutro.forEach(r => {
                const repStatus = r.reputationStatus || 'DESCONHECIDO';
                text += `→ ${r.saleNumber} - fechamento: ${r.totalValue} - ${r.classification}\n`;
                text += `  (${r.status})\n`;
                text += `  **Reputação: ${repStatus}**\n`;
                text += '\n';
            });
            text += '\n';
        }

        if (ok.length > 0) {
            text += 'VENDAS OK:\n';
            text += '--------------------------------------------------------------------------------\n';
            ok.forEach(r => {
                const classification = r.numericValue === 0 ? 'tudo ok' : 'ok';
                const repStatus = r.reputationStatus || 'DESCONHECIDO';
                const moneyStatus = r.moneyAvailability || 'DESCONHECIDO';
                text += `→ ${r.saleNumber} - fechamento: ${r.totalValue} - ${classification}\n`;
                text += `  (${r.status})\n`;
                text += `  **Reputação: ${repStatus}**\n`;
                if (r.numericValue > 0) {
                    text += `  **Dinheiro: ${moneyStatus}**\n`;
                }
                if (r.mercadoPagoLink) {
                    text += `  Link Mercado Pago: ${r.mercadoPagoLink}\n`;
                }
                text += '\n';
            });
            text += '\n';
        }

        if (erros.length > 0) {
            text += 'ERROS:\n';
            text += '--------------------------------------------------------------------------------\n';
            erros.forEach(r => {
                text += `→ ${r.saleNumber || 'Desconhecido'} - Erro: ${r.error}\n\n`;
            });
            text += '\n';
        }

        text += '================================================================================\n';
        text += `Total de vendas: ${allResults.length}\n`;
        text += `Vendas OK: ${ok.length}\n`;
        text += `Vendas para verificar: ${verificar.length}\n`;
        text += `Possível Prejuízo: ${prejuizo.length}\n`;
        text += `Em Andamento: ${neutro.length}\n`;
        text += `Erros: ${erros.length}\n`;
        text += '================================================================================\n';

        const blob = new Blob([text], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `resultados_vendas_${new Date().toISOString().split('T')[0]}.txt`;
        a.click();
        URL.revokeObjectURL(url);
    }
    
    // Novo: Exporta apenas resultados de prejuízo no formato solicitado
    function exportLossResults() {
        const prejuizo = allResults.filter(r => r.type === 'prejuizo');
        
        if (prejuizo.length === 0) {
            alert('Não há resultados de vendas com prejuízo para exportar.');
            return;
        }
        
        let text = '';
        
        prejuizo.forEach(r => {
            // Exemplo de formato solicitado:
            // 2000013369537484 - R$ 11,90 - (Devolução finalizada. O produto não está apto para vender) - AFETADA
            
            // Extrai o valor numérico do totalValue (ex: "-R$ 11,90")
            // O totalValue já está formatado, mas pode ter o sinal de menos. Vamos remover o sinal e manter a formatação.
            const valueMatch = r.totalValue.match(/R\$\s*([\d\.,]+)/);
            const value = valueMatch ? valueMatch[0] : 'R$ 0,00';
            
            // O status (r.status) é o texto que aparece entre parênteses no exemplo do usuário.
            // Exemplo: (Devolução finalizada. O produto não está apto para vender)
            const status = r.status;
            
            const reputation = r.reputationStatus || 'DESCONHECIDA';
            
            text += `${r.saleNumber} - ${value} - (${status}) - ${reputation}\n`;
        });

        const blob = new Blob([text], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `prejuizos_vendas_${new Date().toISOString().split('T')[0]}.txt`;
        a.click();
        URL.revokeObjectURL(url);
    }
    
    // Novo: Exporta para TSV (Excel)
    function exportToTsv() {
        // O usuário quer que o script leia as linhas da página.
        // Como a extensão não tem acesso direto ao DOM da página do Mercado Livre,
        // vamos usar o texto que o usuário colou na textarea, que é a fonte de dados mais próxima.
        const rawText = salesListTextarea.value.trim();
        if (!rawText) {
            alert('A lista de vendas está vazia. Por favor, cole os dados para exportar.');
            return;
        }

        const lines = rawText.split('\\n').map(line => line.trim()).filter(line => line.length > 0);
        const tsvData = [];
        const header = 'ID\\tVALORES COBRADOS (PREJUIZO)\\tREPUTAÇÃO\\tSTATUS';
        tsvData.push(header);

        const regex = /^(\\d{16})\\s*-\\s*R\$\\s*([\\d\\.,]+)\\s*-\\s*\\((.*?)\\)\\s*-\\s*(AFETADA|NÃO AFETADA)/i;

        lines.forEach(line => {
            const match = line.match(regex);
            
            if (match) {
                const id = match[1];
                let valor = match[2].replace('.', '').replace(',', '.'); // Converte para formato numérico (ponto decimal)
                const statusRaw = match[3].trim();
                const reputacao = match[4].toUpperCase();

                // 1. VALORES COBRADOS (PREJUIZO): O valor deve vir NEGATIVO e sem “R$”.
                // Exemplo: "R$ 8,90" vira "-8,90"
                // O valor extraído já é o valor positivo.
                const valorNegativo = '-' + valor.replace('.', ','); // Volta para vírgula como separador decimal

                // 2. STATUS: Tirar os parênteses mantendo apenas o texto interno
                const status = statusRaw; // Já está sem os parênteses devido ao regex

                // 3. REPUTAÇÃO: AFETADA / NÃO AFETADA (já está em match[4])

                const row = `${id}\\t${valorNegativo}\\t${reputacao}\\t${status}`;
                tsvData.push(row);
            }
        });

        const tsvContent = tsvData.join('\\n');

        if (tsvData.length <= 1) {
            alert('Nenhuma linha válida encontrada para exportar no formato TSV.');
            return;
        }

        // 1. Exibir no console
        console.log('--- TSV para Excel ---');
        console.log(tsvContent);
        console.log('----------------------');

        // 2. Copiar automaticamente para o clipboard
        navigator.clipboard.writeText(tsvContent).then(() => {
            alert(`Dados (${tsvData.length - 1} linhas) copiados para o clipboard no formato TSV. Cole no Excel.`);
        }).catch(err => {
            console.error('Erro ao copiar para o clipboard:', err);
            alert('Erro ao copiar para o clipboard. Verifique o console para o conteúdo TSV.');
        });
    }

    // Exporta para XLSX com ExcelJS (suporta formatação de cores)
    async function exportToXlsx() {
        if (typeof ExcelJS === 'undefined') {
            alert('Erro: Biblioteca ExcelJS não carregada.');
            return;
        }
        if (allResults.length === 0) {
            alert('Não há resultados para exportar.');
            return;
        }
        
        // Criar workbook e worksheet
        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet('Prejuizos');
        
        // Definir colunas
        worksheet.columns = [
            { header: 'ID', key: 'id', width: 20 },
            { header: 'STATUS', key: 'status', width: 40 },
            { header: 'REPUTAÇÃO', key: 'reputacao', width: 15 },
            { header: 'TOTAL', key: 'total', width: 12 },
            { header: 'VEREDITO', key: 'veredito', width: 15 },
            { header: 'Reembolso', key: 'reembolso', width: 12 }
        ];
        
        // Adicionar dados e aplicar formatação
        allResults.forEach(r => {
            if (!r.success) return;
            
            const veredito = r.billingCheck && r.billingCheck.checked 
                ? (r.billingCheck.isZero ? 'tudo ok' : 'prejuizo real') 
                : (r.numericValue < 0 ? 'prejuizo real' : 'tudo ok');
            const reembolso = veredito === 'prejuizo real' ? 'abrir chamado' : 'não se aplica';
            
            const row = worksheet.addRow({
                id: r.saleNumber || '',
                status: r.status || '',
                reputacao: r.reputationStatus || '',
                total: r.numericValue || 0,
                veredito: veredito,
                reembolso: reembolso
            });
            
            // Aplicar cor de fundo na linha inteira
            let fillColor;
            if (veredito === 'prejuizo real' && r.reputationStatus === 'AFETADA') {
                fillColor = 'FFA500'; // Laranja (prejuízo real + reputação afetada)
            } else if (veredito === 'prejuizo real') {
                fillColor = 'FFFF00'; // Amarelo (prejuízo real + reputação não afetada)
            } else {
                fillColor = '00FF00'; // Verde (tudo ok)
            }
            
            row.eachCell((cell) => {
                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: fillColor }
                };
            });
        });
        
        // Gerar arquivo e fazer download
        const buffer = await workbook.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `vendas_ml_${new Date().toISOString().split('T')[0]}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
    }

    // Listeners de eventos
    startBtn.addEventListener('click', startProcessing);
    clearBtn.addEventListener('click', clearFields);
    exportBtn.addEventListener('click', exportResults);
    exportLossBtn.addEventListener('click', exportLossResults);
    exportTsvBtn.addEventListener('click', exportToTsv);
    retryBtn.addEventListener('click', retryErrors);
    const exportXlsxBtn = document.getElementById('exportXlsxBtn');
    if (exportXlsxBtn) exportXlsxBtn.addEventListener('click', exportToXlsx);

    // Listener para atualizações do background
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === 'progressUpdate') {
            const percent = (request.current / request.total) * 100;
            progressFill.style.width = `${percent}%`;
            
            const elapsed = Date.now() - startTime;
            const elapsedStr = formatElapsedTime(elapsed);
            const remainingStr = estimateRemainingTime(request.current, request.total, elapsed);
            
            statusText.innerHTML = `
                ⚡ <strong>Processando em paralelo:</strong> ${request.current} de ${request.total} vendas<br>
                📊 Abas ativas: ${request.active} | Na fila: ${request.queued}<br>
                ⏱️ Tempo: ${elapsedStr} | Estimado restante: ${remainingStr}
            `;
            
            // Adiciona apenas os novos resultados (já vem filtrado do background)
            request.results.forEach(newResult => {
                // Verifica se o resultado já existe (deduplicação por saleNumber)
                const exists = allResults.some(r => r.saleNumber === newResult.saleNumber);
                if (!exists) {
                    allResults.push(newResult);
                }
            });
            updateResults();
        } else if (request.action === 'processingComplete') {
            isProcessing = false;
            startBtn.disabled = false;
            startBtn.textContent = 'Iniciar Verificação';
            retryBtn.disabled = false;
            progressFill.style.width = '100%';
            
            const totalTime = formatElapsedTime(Date.now() - startTime);
            statusText.innerHTML = `✅ <strong>Processamento concluído!</strong><br>⏱️ Tempo total: ${totalTime}`;
            
            // Adiciona apenas os novos resultados (já vem filtrado do background)
            request.results.forEach(newResult => {
                // Verifica se o resultado já existe (deduplicação por saleNumber)
                const exists = allResults.some(r => r.saleNumber === newResult.saleNumber);
                if (!exists) {
                    allResults.push(newResult);
                }
            });
            updateResults();
            // Salva os resultados finais
            chrome.storage.local.set({ [RESULTS_KEY]: allResults });
        }
    });

    // Carrega dados salvos ao abrir o popup
    chrome.storage.local.get(['lastSalesList', RESULTS_KEY], (data) => {
        if (data.lastSalesList) {
            salesListTextarea.value = data.lastSalesList;
        }
        
        if (data[RESULTS_KEY] && data[RESULTS_KEY].length > 0) {
            allResults = data[RESULTS_KEY];
            resultsSection.classList.add('active');
            actionButtons.style.display = 'flex';
            updateResults();
            
            // O status é atualizado para indicar que os resultados são antigos
            statusSection.classList.add('active');
            statusText.innerHTML = '✅ <strong>Resultados Anteriores Carregados.</strong>';
            progressFill.style.width = '100%';
        }
        
        // Verifica o estado de processamento no background
        chrome.runtime.sendMessage({ action: 'checkProcessingStatus' }, (response) => {
            if (response && response.isProcessing) {
                isProcessing = true;
                startBtn.disabled = true;
                startBtn.textContent = '⚡ Processando Rápido...';
                statusSection.classList.add('active');
                resultsSection.classList.add('active');
                // O background enviará progressUpdate se estiver processando
            } else {
                // Garante que os botões estão habilitados se não estiver processando
                startBtn.disabled = false;
                startBtn.textContent = 'Iniciar Verificação';
            }
        });
    });

    // Salva a lista e os resultados ao fechar
    window.addEventListener('beforeunload', () => {
        const text = salesListTextarea.value.trim();
        if (text) {
            chrome.storage.local.set({ lastSalesList: text });
        }
        
        // Salva os resultados apenas se houver algum
        if (allResults.length > 0) {
            chrome.storage.local.set({ [RESULTS_KEY]: allResults });
        } else {
            // Limpa os resultados se a lista estiver vazia
            chrome.storage.local.remove(RESULTS_KEY);
        }
    });
})();
