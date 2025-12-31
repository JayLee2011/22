// Socket.io 연결
const socket = io();
let myPlayerId = null;
let myPlayerName = '';
let gameState = null;
let gameRunning = false;

// 캔버스 설정
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const minimapCanvas = document.getElementById('minimap');
const minimapCtx = minimapCanvas.getContext('2d');
const startScreen = document.getElementById('startScreen');
const connectionStatus = document.getElementById('connectionStatus');
const connectionText = document.getElementById('connectionText');
const playerCount = document.getElementById('playerCount');
const playersList = document.getElementById('playersList');
const playerNameInput = document.getElementById('playerName');
const waitingText = document.getElementById('waitingText');

const GRID_SIZE = 20;
const WORLD_SIZE = 3000;
const VIEWPORT_SIZE = 700;
const MINIMAP_SIZE = 150;

canvas.width = VIEWPORT_SIZE;
canvas.height = VIEWPORT_SIZE;
minimapCanvas.width = MINIMAP_SIZE;
minimapCanvas.height = MINIMAP_SIZE;

let camera = { x: 0, y: 0 };
let direction = { x: 0, y: 0 };

// 연결 이벤트
socket.on('connected', (data) => {
    myPlayerId = data.playerId;
    myPlayerName = data.playerName;
    connectionText.textContent = '연결됨';
    connectionStatus.classList.remove('dead');
    waitingText.textContent = '게임에 접속했습니다!';
    startScreen.classList.add('hidden');
    gameRunning = true;
    
    // 이름 설정
    if (playerNameInput.value.trim()) {
        socket.emit('setName', playerNameInput.value.trim());
        myPlayerName = playerNameInput.value.trim();
    }
});

socket.on('connect', () => {
    connectionText.textContent = '연결 중...';
});

socket.on('disconnect', () => {
    connectionText.textContent = '연결 끊김';
    connectionStatus.classList.add('dead');
    gameRunning = false;
    startScreen.classList.remove('hidden');
    waitingText.textContent = '서버 연결이 끊어졌습니다.';
});

// 게임 상태 수신
socket.on('gameState', (state) => {
    gameState = state;
    playerCount.textContent = state.players.length;
    updateUI(state);
    draw(state);
});

// UI 업데이트
function updateUI(state) {
    playersList.innerHTML = '';
    
    state.players.forEach((player, index) => {
        const isMe = player.id === myPlayerId;
        const playerDiv = document.createElement('div');
        playerDiv.className = `player-stats ${isMe ? 'my-player' : ''}`;
        
        let statusText;
        if (player.alive) {
            statusText = '생존';
        } else if (player.respawnTimer > 0) {
            statusText = `리스폰 ${Math.ceil(player.respawnTimer / 60)}초`;
        } else {
            statusText = '사망';
        }
        
        playerDiv.innerHTML = `
            <div class="player-label" style="background: ${player.color};">
                ${isMe ? '👤 ' : ''}${player.name}
            </div>
            <div class="stat-box">
                <div class="stat-label">점수</div>
                <div class="stat-value">${player.score}</div>
            </div>
            <div class="stat-box">
                <div class="stat-label">길이</div>
                <div class="stat-value">${player.snake.length}</div>
            </div>
            <div class="stat-box ${!player.alive ? 'dead' : ''}">
                <div class="stat-label">상태</div>
                <div class="stat-value">${statusText}</div>
            </div>
        `;
        
        playersList.appendChild(playerDiv);
    });
}

// 카메라 업데이트
function updateCamera(state) {
    const myPlayer = state.players.find(p => p.id === myPlayerId);
    if (!myPlayer || !myPlayer.alive) {
        const alivePlayers = state.players.filter(p => p.alive);
        if (alivePlayers.length > 0) {
            let avgX = 0, avgY = 0;
            alivePlayers.forEach(p => {
                avgX += p.snake[0].x;
                avgY += p.snake[0].y;
            });
            avgX /= alivePlayers.length;
            avgY /= alivePlayers.length;
            camera.x = avgX - VIEWPORT_SIZE / 2;
            camera.y = avgY - VIEWPORT_SIZE / 2;
        }
    } else {
        camera.x = myPlayer.snake[0].x - VIEWPORT_SIZE / 2;
        camera.y = myPlayer.snake[0].y - VIEWPORT_SIZE / 2;
    }
    
    camera.x = Math.max(0, Math.min(WORLD_SIZE - VIEWPORT_SIZE, camera.x));
    camera.y = Math.max(0, Math.min(WORLD_SIZE - VIEWPORT_SIZE, camera.y));
}

// 그리기
function draw(state) {
    if (!state) return;
    
    updateCamera(state);
    
    // 배경
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, VIEWPORT_SIZE, VIEWPORT_SIZE);
    
    // 그리드
    ctx.strokeStyle = '#16213e';
    ctx.lineWidth = 1;
    const gridStartX = Math.floor(camera.x / GRID_SIZE) * GRID_SIZE;
    const gridStartY = Math.floor(camera.y / GRID_SIZE) * GRID_SIZE;
    
    for (let x = gridStartX; x < camera.x + VIEWPORT_SIZE; x += GRID_SIZE) {
        const screenX = x - camera.x;
        ctx.beginPath();
        ctx.moveTo(screenX, 0);
        ctx.lineTo(screenX, VIEWPORT_SIZE);
        ctx.stroke();
    }
    
    for (let y = gridStartY; y < camera.y + VIEWPORT_SIZE; y += GRID_SIZE) {
        const screenY = y - camera.y;
        ctx.beginPath();
        ctx.moveTo(0, screenY);
        ctx.lineTo(VIEWPORT_SIZE, screenY);
        ctx.stroke();
    }
    
    // 장애물
    state.obstacles.forEach(obs => {
        const screenX = obs.x - camera.x;
        const screenY = obs.y - camera.y;
        
        if (screenX > -GRID_SIZE && screenX < VIEWPORT_SIZE + GRID_SIZE &&
            screenY > -GRID_SIZE && screenY < VIEWPORT_SIZE + GRID_SIZE) {
            ctx.fillStyle = '#7f8c8d';
            ctx.fillRect(screenX + 1, screenY + 1, GRID_SIZE - 2, GRID_SIZE - 2);
            ctx.strokeStyle = '#34495e';
            ctx.lineWidth = 2;
            ctx.strokeRect(screenX + 1, screenY + 1, GRID_SIZE - 2, GRID_SIZE - 2);
        }
    });
    
    // 움직이는 장애물
    state.movingObstacles.forEach(mo => {
        const screenX = mo.x - camera.x;
        const screenY = mo.y - camera.y;
        
        if (screenX > -GRID_SIZE && screenX < VIEWPORT_SIZE + GRID_SIZE &&
            screenY > -GRID_SIZE && screenY < VIEWPORT_SIZE + GRID_SIZE) {
            ctx.fillStyle = '#e74c3c';
            ctx.fillRect(screenX + 1, screenY + 1, mo.size - 2, mo.size - 2);
            ctx.strokeStyle = '#c0392b';
            ctx.lineWidth = 2;
            ctx.strokeRect(screenX + 1, screenY + 1, mo.size - 2, mo.size - 2);
        }
    });
    
    // 음식
    state.foods.forEach(food => {
        const screenX = food.x - camera.x;
        const screenY = food.y - camera.y;
        
        if (screenX > -GRID_SIZE && screenX < VIEWPORT_SIZE + GRID_SIZE &&
            screenY > -GRID_SIZE && screenY < VIEWPORT_SIZE + GRID_SIZE) {
            const drawX = screenX + GRID_SIZE / 2;
            const drawY = screenY + GRID_SIZE / 2;
            
            let color, shadowColor, size = GRID_SIZE / 2 - 2;
            
            switch(food.type) {
                case 'normal': color = '#e74c3c'; shadowColor = 'rgba(231, 76, 60, 0.5)'; break;
                case 'gold': color = '#f39c12'; shadowColor = 'rgba(243, 156, 18, 0.5)'; break;
                case 'poison': color = '#9b59b6'; shadowColor = 'rgba(155, 89, 182, 0.5)'; break;
                case 'speed': color = '#3498db'; shadowColor = 'rgba(52, 152, 219, 0.5)'; break;
                case 'invincible': color = '#e67e22'; shadowColor = 'rgba(230, 126, 34, 0.5)'; break;
                case 'multiplier': color = '#1abc9c'; shadowColor = 'rgba(26, 188, 156, 0.5)'; break;
                case 'shrink': color = '#95a5a6'; shadowColor = 'rgba(149, 165, 166, 0.5)'; break;
                case 'mega': color = '#e67e22'; shadowColor = 'rgba(230, 126, 34, 0.5)'; size = GRID_SIZE; break;
            }
            
            ctx.fillStyle = color;
            ctx.shadowColor = shadowColor;
            ctx.shadowBlur = 15;
            ctx.beginPath();
            ctx.arc(drawX, drawY, size, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;
        }
    });
    
    // 플레이어들
    state.players.forEach(player => {
        if (!player.alive) return;
        
        player.snake.forEach((segment, index) => {
            const screenX = segment.x - camera.x;
            const screenY = segment.y - camera.y;
            
            if (screenX > -GRID_SIZE && screenX < VIEWPORT_SIZE + GRID_SIZE &&
                screenY > -GRID_SIZE && screenY < VIEWPORT_SIZE + GRID_SIZE) {
                
                const isMe = player.id === myPlayerId;
                if (isMe && player.powerups.invincible.active && index === 0) {
                    ctx.globalAlpha = 0.7 + Math.sin(Date.now() / 100) * 0.3;
                }
                
                if (index === 0) {
                    ctx.fillStyle = (isMe && player.powerups.invincible.active) ? '#e67e22' : player.color;
                } else {
                    ctx.fillStyle = (isMe && player.powerups.invincible.active) ? '#d35400' : player.bodyColor;
                }
                ctx.fillRect(screenX + 2, screenY + 2, GRID_SIZE - 4, GRID_SIZE - 4);
                
                if (index === 0 && player.snake.length > 1) {
                    ctx.fillStyle = '#fff';
                    const eyeSize = 3;
                    const eyeOffset = 6;
                    const dir = player.snake.length > 1 ? 
                        { x: player.snake[0].x - player.snake[1].x, y: player.snake[0].y - player.snake[1].y } :
                        { x: 0, y: -GRID_SIZE };
                    
                    if (dir.x > 0) {
                        ctx.fillRect(screenX + GRID_SIZE - eyeOffset, screenY + 5, eyeSize, eyeSize);
                        ctx.fillRect(screenX + GRID_SIZE - eyeOffset, screenY + GRID_SIZE - 8, eyeSize, eyeSize);
                    } else if (dir.x < 0) {
                        ctx.fillRect(screenX + eyeOffset - eyeSize, screenY + 5, eyeSize, eyeSize);
                        ctx.fillRect(screenX + eyeOffset - eyeSize, screenY + GRID_SIZE - 8, eyeSize, eyeSize);
                    } else if (dir.y > 0) {
                        ctx.fillRect(screenX + 5, screenY + GRID_SIZE - eyeOffset, eyeSize, eyeSize);
                        ctx.fillRect(screenX + GRID_SIZE - 8, screenY + GRID_SIZE - eyeOffset, eyeSize, eyeSize);
                    } else if (dir.y < 0) {
                        ctx.fillRect(screenX + 5, screenY + eyeOffset - eyeSize, eyeSize, eyeSize);
                        ctx.fillRect(screenX + GRID_SIZE - 8, screenY + eyeOffset - eyeSize, eyeSize, eyeSize);
                    }
                }
                
                ctx.globalAlpha = 1;
            }
        });
    });
    
    drawMinimap(state);
}

// 미니맵 그리기
function drawMinimap(state) {
    const scale = MINIMAP_SIZE / WORLD_SIZE;
    
    minimapCtx.fillStyle = '#1a1a2e';
    minimapCtx.fillRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);
    
    minimapCtx.fillStyle = '#7f8c8d';
    state.obstacles.forEach(obs => {
        minimapCtx.fillRect(obs.x * scale, obs.y * scale, 2, 2);
    });
    
    minimapCtx.fillStyle = '#e74c3c';
    state.movingObstacles.forEach(mo => {
        minimapCtx.fillRect(mo.x * scale, mo.y * scale, 3, 3);
    });
    
    state.foods.forEach(food => {
        let color = '#e74c3c';
        if (food.type === 'gold') color = '#f39c12';
        else if (food.type === 'poison') color = '#9b59b6';
        else if (food.type === 'mega') color = '#e67e22';
        minimapCtx.fillStyle = color;
        minimapCtx.beginPath();
        minimapCtx.arc(food.x * scale, food.y * scale, 2, 0, Math.PI * 2);
        minimapCtx.fill();
    });
    
    state.players.forEach(player => {
        if (!player.alive) return;
        minimapCtx.fillStyle = player.color;
        player.snake.forEach((segment, index) => {
            if (index === 0) {
                minimapCtx.fillStyle = player.color;
            } else {
                minimapCtx.fillStyle = player.bodyColor;
            }
            minimapCtx.fillRect(segment.x * scale - 1, segment.y * scale - 1, 3, 3);
        });
    });
    
    minimapCtx.strokeStyle = '#fff';
    minimapCtx.lineWidth = 2;
    minimapCtx.strokeRect(camera.x * scale, camera.y * scale, 
                         VIEWPORT_SIZE * scale, VIEWPORT_SIZE * scale);
}

// 키보드 입력
document.addEventListener('keydown', (e) => {
    if (!gameRunning || !myPlayerId) return;
    
    let newDirection = { x: 0, y: 0 };
    
    switch(e.key) {
        case 'ArrowUp':
        case 'w':
        case 'W':
            newDirection = { x: 0, y: -GRID_SIZE };
            break;
        case 'ArrowDown':
        case 's':
        case 'S':
            newDirection = { x: 0, y: GRID_SIZE };
            break;
        case 'ArrowLeft':
        case 'a':
        case 'A':
            newDirection = { x: -GRID_SIZE, y: 0 };
            break;
        case 'ArrowRight':
        case 'd':
        case 'D':
            newDirection = { x: GRID_SIZE, y: 0 };
            break;
    }
    
    if (newDirection.x !== 0 || newDirection.y !== 0) {
        // 반대 방향으로는 갈 수 없음
        if (newDirection.x !== -direction.x || newDirection.y !== -direction.y) {
            direction = newDirection;
            socket.emit('direction', direction);
        }
    }
});

// 이름 입력
playerNameInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && playerNameInput.value.trim()) {
        socket.emit('setName', playerNameInput.value.trim());
        myPlayerName = playerNameInput.value.trim();
    }
});

// 초기 그리기
ctx.fillStyle = '#1a1a2e';
ctx.fillRect(0, 0, VIEWPORT_SIZE, VIEWPORT_SIZE);
