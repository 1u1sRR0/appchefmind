window.login = login;
window.showRegister = showRegister;
window.register = register;
window.showLogin = showLogin;
window.logout = logout;
window.previewImage = previewImage;
window.analyzeImage = analyzeImage;
window.toggleAccordion = toggleAccordion;
window.showHistory = showHistory; // NUEVO
window.closeHistory = closeHistory; // NUEVO

let currentToken = null;
let currentUser = null;
let userLocation = null;
let progressInterval = null; 

document.addEventListener('DOMContentLoaded', function() {
    checkAuthStatus();
    getUserLocation();
});

async function translateText(text) {
    if (!text) return "";
    try {
        const res = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=es&dt=t&q=${encodeURIComponent(text)}`);
        const data = await res.json();
        return data[0].map(item => item[0]).join('');
    } catch (e) {
        return text; 
    }
}

async function login() {
    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;

    if (!username || !password) return showAlert('Completa todos los campos', 'error');

    try {
        const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const data = await response.json();

        if (response.ok) {
            currentToken = data.token;
            currentUser = username;
            localStorage.setItem('token', currentToken);
            localStorage.setItem('user', currentUser);
            showAuthenticatedUI();
            showAlert('¡Hola de nuevo!', 'success');
        } else {
            showAlert(data.error || 'Credenciales incorrectas', 'error');
        }
    } catch (error) {
        showAlert('Error de conexión', 'error');
    }
}

async function register() {
    const username = document.getElementById('reg-username').value;
    const email = document.getElementById('reg-email').value;
    const password = document.getElementById('reg-password').value;

    if (!username || !email || !password) return showAlert('Completa los campos', 'error');

    try {
        const response = await fetch('/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, email, password })
        });
        if (response.ok) {
            showAlert('Perfil creado. Inicia sesión.', 'success');
            showLogin();
        } else {
            const data = await response.json();
            showAlert(data.error || 'Error al registrar', 'error');
        }
    } catch (error) {
        showAlert('Error de conexión', 'error');
    }
}

function logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    currentToken = null;
    currentUser = null;
    location.reload();
}

function checkAuthStatus() {
    const token = localStorage.getItem('token');
    const user = localStorage.getItem('user');
    if (token && user) {
        currentToken = token;
        currentUser = user;
        showAuthenticatedUI();
    } else {
        showUnauthenticatedUI();
    }
}

async function getUserLocation() {
    const locStatus = document.getElementById('location-status');
    if (!navigator.geolocation) {
        locStatus.textContent = 'Sin soporte GPS';
        return;
    }

    try {
        const position = await new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10000 });
        });
        userLocation = { lat: position.coords.latitude, lon: position.coords.longitude };
        
        const response = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${userLocation.lat}&lon=${userLocation.lon}&format=json`);
        const data = await response.json();
        const city = data.address?.city || data.address?.town || data.address?.village || 'Detectada';
        locStatus.textContent = city;
    } catch (error) {
        locStatus.textContent = 'Ubicación Manual';
    }
}

async function showHistory() {
    const modal = document.getElementById('history-modal');
    const container = document.getElementById('history-content');
    
    modal.style.display = 'flex';
    container.innerHTML = '<p style="text-align:center; color:#888;">Cargando tu historial...</p>';

    try {
        const response = await fetch('/api/history', {
            headers: { 'Authorization': `Bearer ${currentToken}` }
        });
        const data = await response.json();

        if (response.ok) {
            if (!data.history || data.history.length === 0) {
                container.innerHTML = '<p style="text-align:center; color:#888;">Aún no tienes recetas guardadas. ¡Analiza tu primera foto!</p>';
                return;
            }

            container.innerHTML = data.history.map(item => {
                const date = new Date(item.createdAt).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute:'2-digit' });
                const ings = item.detectedIngredients ? item.detectedIngredients.slice(0, 4).join(', ') + '...' : 'Varios ingredientes';
                const weather = item.weatherContext || 'moderado';
                
                return `
                    <div class="history-item">
                        <div style="font-size: 0.8rem; color: #666; margin-bottom: 4px;">📅 ${date} | 🌤️ Clima: ${weather}</div>
                        <div style="font-weight: 700; font-size: 1.1rem; color: #1a1a1a; margin-bottom: 4px;">👨‍🍳 ${item.generatedRecipe || 'Receta de ChefMind'}</div>
                        <div style="font-size: 0.9rem; color: #444;">🛒 <strong>Detectado:</strong> ${ings}</div>
                    </div>
                `;
            }).join('');
        } else {
            container.innerHTML = `<p style="color:red; text-align:center;">Error: ${data.error || 'No se pudo cargar'}</p>`;
        }
    } catch (error) {
        container.innerHTML = '<p style="color:red; text-align:center;">Error de conexión con el servidor.</p>';
    }
}

function closeHistory() {
    document.getElementById('history-modal').style.display = 'none';
}

function previewImage() {
    const file = document.getElementById('image-input').files[0];
    if (file) {
        const reader = new FileReader();
        reader.onload = function(e) {
            document.getElementById('upload-placeholder').style.display = 'none';
            const previewContainer = document.getElementById('preview-container');
            const preview = document.getElementById('image-preview');
            const scanner = document.getElementById('scanner-line');
            
            preview.src = e.target.result;
            previewContainer.style.display = 'block';
            scanner.style.display = 'none'; 
        };
        reader.readAsDataURL(file);
    }
}

function setProgress(percent, text = "") {
    const container = document.getElementById('progress-container');
    const bar = document.getElementById('progress-bar');
    const msg = document.getElementById('progress-text');
    
    if (container && bar && msg) {
        container.style.display = 'block';
        bar.style.width = percent + '%';
        if (text) msg.textContent = text;
        
        if (percent >= 100) {
            setTimeout(() => { container.style.display = 'none'; }, 1500);
        }
    }
}

async function analyzeImage() {
    const fileInput = document.getElementById('image-input');
    if (!fileInput.files[0]) return showAlert('Selecciona una imagen', 'error');

    const button = document.getElementById('analyze-btn');
    const scannerLine = document.getElementById('scanner-line');
    
    button.disabled = true;
    button.textContent = 'Procesando...';
    scannerLine.style.display = 'block'; 
    
    let simProgress = 10;
    setProgress(simProgress, 'Iniciando escáner visual...');
    
    progressInterval = setInterval(() => {
        if (simProgress < 85) {
            simProgress += Math.random() * 4; 
            if (simProgress > 85) simProgress = 85;
            
            let text = 'Procesando imagen...';
            if (simProgress > 25) text = 'Identificando alimentos con IA...';
            if (simProgress > 50) text = 'Buscando recetas óptimas...';
            if (simProgress > 75) text = 'Traduciendo y formateando...';
            
            setProgress(simProgress, text);
        }
    }, 800);

    try {
        const base64 = await fileToBase64(fileInput.files[0]);

        const requestBody = { image: base64, username: currentUser };
        if (userLocation) requestBody.location = userLocation; // Como objeto, no string

        const response = await fetch('/api/chef/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${currentToken}` },
            body: JSON.stringify(requestBody)
        });

        const data = await response.json();
        console.log('🧪 RESPUESTA BACKEND:', data);
        clearInterval(progressInterval);

        if (response.ok) {
            setProgress(100, '¡Análisis Completado!');
            displayResults(data);
        } else {
            showAlert(data.error || 'Error en servidor', 'error');
            setProgress(0);
        }
    } catch (error) {
        clearInterval(progressInterval);
        showAlert('Error de red', 'error');
        setProgress(0);
    } finally {
        button.disabled = false;
        button.textContent = 'Analizar Ingredientes';
        scannerLine.style.display = 'none'; 
    }
}

function displayResults(data) {
    const resultsDiv = document.getElementById('results');
    resultsDiv.style.display = 'grid';
    resultsDiv.innerHTML = '';

    const createAccordion = (title, contentHTML, span2 = true, id="") => `
        <div class="bento-accordion ${span2 ? 'col-span-2' : ''}" id="${id}">
            <div class="accordion-header collapsed" onclick="toggleAccordion(this)">
                <span class="acc-title">${title}</span>
                <svg class="arrow-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>
            </div>
            <div class="accordion-content collapsed acc-body">
                ${contentHTML}
            </div>
        </div>`;

    if (data.weather && !data.weather.fallback) {
        const w = data.weather;
        const desc = w.description.toLowerCase();
        let iconHtml = '<div class="anim-cloud">☁️</div>'; // default

        if (desc.includes('clear') || desc.includes('sol') || desc.includes('despejado') || desc.includes('claro')) iconHtml = '<div class="anim-sun">☀️</div>';
        else if (desc.includes('rain') || desc.includes('lluv') || desc.includes('chubasco')) iconHtml = '<div class="anim-rain">🌧️</div>';
        else if (desc.includes('snow') || desc.includes('niev')) iconHtml = '<div class="anim-snow">❄️</div>';
        else if (desc.includes('storm') || desc.includes('torm')) iconHtml = '<div class="anim-rain">⛈️</div>';

        resultsDiv.insertAdjacentHTML('beforeend', `
            <div class="bento-card col-span-2 weather-bento">
                <div style="display:flex; align-items:center; gap: 16px;">
                    ${iconHtml}
                    <div>
                        <h3 style="font-size:1.1rem; margin-bottom:2px;">Clima Local</h3>
                        <p class="weather-desc">${w.description}</p>
                    </div>
                </div>
                <div class="weather-temp">${Math.round(w.temp)}°</div>
            </div>`);
    }

    const ingredients =
    data.imageAnalysis?.ingredientes ||
    data.ingredientes ||
    data.recipe?.ingredientes_usados ||
    [];
    if (ingredients.length > 0) {
        const cats = categorizeIngredients(ingredients);
        let ingContent = '';
        Object.entries(cats).forEach(([cat, items]) => {
            ingContent += `
                <div class="ing-cat-block">
                    <h4>${cat}</h4>
                    <div class="ing-grid">
                        ${items.map(i => `<span class="ing-pill">${i}</span>`).join('')}
                    </div>
                </div>`;
        });
        
        resultsDiv.insertAdjacentHTML('beforeend', `
            <div class="bento-accordion col-span-2">
                <div class="accordion-header" onclick="toggleAccordion(this)">
                    <span>🛒 Inventario Detectado (${ingredients.length})</span>
                    <svg class="arrow-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>
                </div>
                <div class="accordion-content">
                    ${ingContent}
                </div>
            </div>`);
    } else {
        resultsDiv.insertAdjacentHTML('beforeend', `
            <div class="bento-card col-span-2" style="text-align:center; padding: 20px;">
                <p style="color: var(--text-muted);">⚠️ No se pudieron detectar ingredientes.</p>
            </div>`);
    }

    if (data.recipe && data.recipe.nombre_receta) {
        const r = data.recipe;
        
        let aiIngsHtml = '';
        const used = r.usedIngredients || r.ingredientes_usados || [];
        const missed = r.missedIngredients || r.ingredientes_faltantes || [];
        
        if (used.length > 0 || missed.length > 0) {
            aiIngsHtml += `<div class="recipe-stats" style="margin-bottom:16px;">
                <div class="stat-item used" style="flex:1;">
                    <span class="stat-label" style="color:#2E7D32;">✅ TIENES</span>
                    <span class="stat-count" style="color:#2E7D32;">${used.length}</span>
                </div>
                <div class="stat-item missed" style="flex:1;">
                    <span class="stat-label" style="color:#D32F2F;">❌ FALTAN</span>
                    <span class="stat-count" style="color:#D32F2F;">${missed.length}</span>
                </div>
            </div>`;
            
            if (used.length > 0) {
                aiIngsHtml += `<div class="ing-cat-block" style="margin-bottom:16px;">
                    <h4 style="color: #2E7D32;">✅ Ingredientes que tienes</h4>
                    <div class="ing-grid">${used.map(i => `<span class="ing-pill" style="background:#E8F5E9; border-color:#A5D6A7; color:#2E7D32;">${i}</span>`).join('')}</div>
                </div>`;
            }
            if (missed.length > 0) {
                aiIngsHtml += `<div class="ing-cat-block" style="margin-bottom:16px;">
                    <h4 style="color: #D32F2F;">❌ Ingredientes que te faltan</h4>
                    <div class="ing-grid">${missed.map(i => `<span class="ing-pill" style="background:#FFE5E5; border-color:#EF9A9A; color:#D32F2F;">${i}</span>`).join('')}</div>
                </div>`;
            }
        }

        const steps = (r.pasos || []).map((s, i) => `
            <div class="step-item"><div class="step-num">${i+1}</div><div class="step-text">${s}</div></div>
        `).join('');
        
        const aiContent = `
            <div class="recipe-stats">
                <span class="stat-pill">⏱️ ${r.tiempo_minutos || '?'} min</span>
                <span class="stat-pill">🔥 ${r.calorias_aproximadas || 'N/A'} kcal</span>
            </div>
            ${aiIngsHtml}
            ${steps ? `<h4 style="margin:16px 0 12px; font-size: 1rem;">Instrucciones</h4><div class="step-list">${steps}</div>` : ''}
        `;
        resultsDiv.insertAdjacentHTML('beforeend', createAccordion(`👨‍🍳 ChefMind: ${r.nombre_receta}`, aiContent));
    }

    if (data.spoonacularRecipes && data.spoonacularRecipes.length > 0) {
        let sortedRecipes = data.spoonacularRecipes.sort((a, b) => {
            const aUsed = a.usedIngredientCount || (a.usedIngredients ? a.usedIngredients.length : 0);
            const bUsed = b.usedIngredientCount || (b.usedIngredients ? b.usedIngredients.length : 0);
            const aMissed = a.missedIngredientCount || (a.missedIngredients ? a.missedIngredients.length : 0);
            const bMissed = b.missedIngredientCount || (b.missedIngredients ? b.missedIngredients.length : 0);
            if (aUsed !== bUsed) return bUsed - aUsed; 
            return aMissed - bMissed; 
        });

        sortedRecipes.forEach((recipe, index) => {
            let ingsHtml = '';
            const recId = `sp-rec-${index}`;
            
            if (recipe.usedIngredients || recipe.missedIngredients) {
                let uIng = recipe.usedIngredients || [];
                let mIng = recipe.missedIngredients || [];
                
                ingsHtml += `<div class="recipe-stats" style="margin-bottom:16px;">
                    <div class="stat-item used" style="flex:1;">
                        <span class="stat-label" style="color:#2E7D32;">✅ TIENES</span>
                        <span class="stat-count" style="color:#2E7D32;">${recipe.usedIngredientCount || uIng.length}</span>
                    </div>
                    <div class="stat-item missed" style="flex:1;">
                        <span class="stat-label" style="color:#D32F2F;">❌ FALTAN</span>
                        <span class="stat-count" style="color:#D32F2F;">${recipe.missedIngredientCount || mIng.length}</span>
                    </div>
                </div>`;
                
                if (uIng.length > 0) {
                    ingsHtml += `<div class="ing-cat-block" style="margin-bottom:16px;">
                        <h4 style="color: #2E7D32;">✅ Ingredientes que tienes</h4>
                        <div class="ing-grid">${uIng.map((i, idx) => `<span class="ing-pill sp-ing-used-${index}-${idx}" style="background:#E8F5E9; border-color:#A5D6A7; color:#2E7D32;">${i.name}</span>`).join('')}</div>
                    </div>`;
                }
                if (mIng.length > 0) {
                    ingsHtml += `<div class="ing-cat-block" style="margin-bottom:16px;">
                        <h4 style="color: #D32F2F;">❌ Ingredientes que te faltan</h4>
                        <div class="ing-grid">${mIng.map((i, idx) => `<span class="ing-pill sp-ing-missed-${index}-${idx}" style="background:#FFE5E5; border-color:#EF9A9A; color:#D32F2F;">${i.name}</span>`).join('')}</div>
                    </div>`;
                }
            }

            let spContent = `
                ${recipe.image ? `<img src="${recipe.image}" class="recipe-img">` : ''}
                <div class="recipe-stats">
                    <span class="stat-pill">⏱️ ${recipe.readyInMinutes || '?'} min</span>
                    <span class="stat-pill">👥 ${recipe.servings || '?'} raciones</span>
                </div>
                ${ingsHtml}
                
                ${recipe.instructions ? `
                    <h4 style="margin:20px 0 12px; font-size: 1rem;">Preparación</h4>
                    <div class="sp-instructions" style="font-size:0.95rem; color:var(--text-main);">${recipe.instructions}</div>
                ` : ''}
                
                ${recipe.sourceUrl || recipe.spoonacularSourceUrl ? `
                    <a href="${recipe.sourceUrl || recipe.spoonacularSourceUrl}" target="_blank" class="bento-btn-text" style="display:block; text-align:center; margin-top:20px;">Ver receta original completa</a>
                ` : ''}
            `;
            
            resultsDiv.insertAdjacentHTML('beforeend', createAccordion(`🍳 WEB: ${recipe.title}`, spContent, true, recId));
            
            translateText(recipe.title).then(esTitle => {
                document.querySelector(`#${recId} .acc-title`).innerText = `🍳 WEB: ${esTitle}`;
            });
            if(recipe.instructions) {
                 translateText(recipe.instructions).then(esInst => {
                    const instDiv = document.querySelector(`#${recId} .sp-instructions`);
                    if(instDiv) instDiv.innerHTML = esInst;
                });
            }
            if (recipe.usedIngredients) {
                recipe.usedIngredients.forEach((ing, idx) => {
                    translateText(ing.name).then(esName => {
                        const pill = document.querySelector(`.sp-ing-used-${index}-${idx}`);
                        if(pill) pill.innerText = esName;
                    });
                });
            }
            if (recipe.missedIngredients) {
                recipe.missedIngredients.forEach((ing, idx) => {
                    translateText(ing.name).then(esName => {
                        const pill = document.querySelector(`.sp-ing-missed-${index}-${idx}`);
                        if(pill) pill.innerText = esName;
                    });
                });
            }
        });
    }

    if (data.shops && data.shops.length > 0) {
        let shopContent = data.shops.slice(0, 4).map(s => `
            <div class="shop-card">
                <div class="shop-title">🏪 ${s.name}</div>
                <div class="shop-address">${s.address}</div>
                ${s.distance ? `<div class="shop-distance">📍 A ${s.distance.toFixed(1)} km</div>` : ''}
            </div>
        `).join('');

        resultsDiv.insertAdjacentHTML('beforeend', createAccordion(`🛒 Supermercados Cercanos`, shopContent));
    }

    resultsDiv.scrollIntoView({ behavior: 'smooth' });
}

function categorizeIngredient(ingRaw) {
    const ing = ingRaw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    
    const proteins = ['pollo', 'carne', 'cerdo', 'ternera', 'vaca', 'pescado', 'salmon', 'atun', 'huevo', 'pavo', 'bacon', 'tocino', 'jamon', 'salchicha', 'chorizo', 'tofu', 'seitan', 'lomo', 'merluza', 'gambas', 'langostino'];
    const veggies = ['tomate', 'lechuga', 'cebolla', 'ajo', 'zanahoria', 'pimiento', 'patata', 'papa', 'brocoli', 'coliflor', 'espinaca', 'calabacin', 'berenjena', 'pepino', 'champiñon', 'seta', 'puerro', 'apio', 'calabaza'];
    const fruits = ['manzana', 'platano', 'limon', 'naranja', 'fruta', 'fresa', 'uva', 'pera', 'kiwi', 'aguacate', 'mandarina', 'melon', 'sandia', 'arandano'];
    const dairy = ['leche', 'queso', 'yogur', 'mantequilla', 'nata', 'crema', 'mozzarella', 'parmesano'];
    const carbsPantry = ['arroz', 'pasta', 'pan', 'harina', 'avena', 'fideo', 'lenteja', 'garbanzo', 'frijol', 'alubia', 'macarron', 'quinoa', 'cereal'];
    const condiments = ['aceite', 'vinagre', 'sal', 'azucar', 'pimienta', 'salsa', 'mayonesa', 'ketchup', 'mostaza', 'oregano', 'albahaca', 'canela', 'miel', 'soja'];

    if (proteins.some(k => ing.includes(k))) return '🥩 Proteínas';
    if (veggies.some(k => ing.includes(k))) return '🥦 Vegetales';
    if (fruits.some(k => ing.includes(k))) return '🍎 Frutas';
    if (dairy.some(k => ing.includes(k))) return '🧀 Lácteos';
    if (carbsPantry.some(k => ing.includes(k))) return '🌾 Cereales y Legumbres';
    if (condiments.some(k => ing.includes(k))) return '🧂 Despensa y Salsas';
    
    return '📦 Otros';
}

function categorizeIngredients(ings) {
    const cats = { '🥩 Proteínas':[], '🥦 Vegetales':[], '🍎 Frutas':[], '🧀 Lácteos':[], '🌾 Cereales y Legumbres':[], '🧂 Despensa y Salsas':[], '📦 Otros':[] };
    ings.forEach(ing => {
        const cat = categorizeIngredient(ing);
        cats[cat].push(ing);
    });
    Object.keys(cats).forEach(key => { if (cats[key].length === 0) delete cats[key]; });
    return cats;
}

function toggleAccordion(header) {
    header.classList.toggle('collapsed');
    const content = header.nextElementSibling;
    content.classList.toggle('collapsed');
}

function showAuthenticatedUI() {
    document.getElementById('auth-section').style.display = 'none';
    document.getElementById('main-section').style.display = 'block';
    document.getElementById('current-user').textContent = currentUser;
}
function showUnauthenticatedUI() {
    document.getElementById('auth-section').style.display = 'grid';
    document.getElementById('main-section').style.display = 'none';
}
function showRegister() {
    document.getElementById('login-form').style.display = 'none';
    document.getElementById('register-form').style.display = 'block';
}
function showLogin() {
    document.getElementById('login-form').style.display = 'block';
    document.getElementById('register-form').style.display = 'none';
}

function showAlert(msg, type) {
    const div = document.createElement('div');
    div.className = `toast-alert ${type === 'error' ? 'toast-error' : 'toast-success'}`;
    div.textContent = msg;
    document.body.appendChild(div);
    setTimeout(() => div.remove(), 3500);
}

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => {
            const img = new Image();
            img.src = reader.result;
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const MAX_WIDTH = 512;
                let width = img.width;
                let height = img.height;

                if (width > MAX_WIDTH) {
                    height *= MAX_WIDTH / width;
                    width = MAX_WIDTH;
                }

                canvas.width = width;
                canvas.height = height;

                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                resolve(canvas.toDataURL('image/jpeg', 0.5).split(',')[1]);
            };
        };
        reader.onerror = e => reject(e);
    });
}