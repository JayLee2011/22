const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// 정적 파일 서빙
app.use(express.static(__dirname));

// 게임 상태
const GRID_SIZE = 20;
const WORLD_SIZE = 3000;
const RESPAWN_TIME = 180;

let players = new Map(); // socketId -> player
let foods = [];
let obstacles = [];
let movingObstacles = [];
let level = 1;
let gameInterval = null;
let gameSpeed = 120;

// 아이템 타입
const ITEM_TYPES = {
    NORMAL_FOOD: 'normal',
    GOLD_FOOD: 'gold',
    POISON: 'poison',
    SPEED_BOOST: 'speed',
    INVINCIBLE: 'invincible',
    MULTIPLIER: 'multiplier',
    SHRINK: 'shrink',
    MEGA_FOOD: 'mega'
};

// 색상 팔레트
const COLORS = [
    { color: '#2ecc71', bodyColor: '#27ae60' },
    { color: '#3498db', bodyColor: '#2980b9' },
    { color: '#e74c3c', bodyColor: '#c0392b' },
    { color: '#f39c12', bodyColor: '#e67e22' },
    { color: '#9b59b6', bodyColor: '#8e44ad' },
    { color: '#1abc9c', bodyColor: '#16a085' },
    { color: '#e67e22', bodyColor: '#d35400' },
    { color: '#34495e', bodyColor: '#2c3e50' }
];

// 랜덤 위치
function randomPosition() {
    return {
        x: Math.floor(Math.random() * (WORLD_SIZE / GRID_SIZE)) * GRID_SIZE,
        y: Math.floor(Math.random() * (WORLD_SIZE / GRID_SIZE)) * GRID_SIZE
    };
}

// 안전한 리스폰 위치
function findSafeRespawnPosition() {
    let attempts = 0;
    let position;
    
    do {
        position = randomPosition();
        attempts++;
        
        const tooClose = Array.from(players.values()).some(player => {
            if (!player.alive) return false;
            return player.snake.some(segment => 
                Math.abs(segment.x - position.x) < GRID_SIZE * 10 &&
                Math.abs(segment.y - position.y) < GRID_SIZE * 10
            );
        });
        
        const obstacleCollision = obstacles.some(obs => 
            obs.x === position.x && obs.y === position.y
        );
        
        const movingObstacleTooClose = movingObstacles.some(mo =>
            Math.abs(mo.x - position.x) < GRID_SIZE * 5 &&
            Math.abs(mo.y - position.y) < GRID_SIZE * 5
        );
        
        if (!tooClose && !obstacleCollision && !movingObstacleTooClose) {
            return position;
        }
    } while (attempts < 200);
    
    return { x: WORLD_SIZE / 2, y: WORLD_SIZE / 2 };
}

// 음식 생성
function generateFood() {
    const foodCount = Math.min(5 + Math.floor(level / 2), 10);
    
    while (foods.length < foodCount) {
        let newFood;
        let attempts = 0;
        do {
            newFood = randomPosition();
            attempts++;
        } while (
            (Array.from(players.values()).some(p => 
                p.snake.some(segment => segment.x === newFood.x && segment.y === newFood.y)) ||
             obstacles.some(obs => obs.x === newFood.x && obs.y === newFood.y) ||
             foods.some(f => f.x === newFood.x && f.y === newFood.y) ||
             movingObstacles.some(mo => 
                 Math.abs(mo.x - newFood.x) < GRID_SIZE && 
                 Math.abs(mo.y - newFood.y) < GRID_SIZE)) &&
            attempts < 100
        );

        if (attempts < 100) {
            const rand = Math.random();
            let type;
            if (rand < 0.4) type = ITEM_TYPES.NORMAL_FOOD;
            else if (rand < 0.6) type = ITEM_TYPES.GOLD_FOOD;
            else if (rand < 0.7) type = ITEM_TYPES.POISON;
            else if (rand < 0.8) type = ITEM_TYPES.SPEED_BOOST;
            else if (rand < 0.87) type = ITEM_TYPES.INVINCIBLE;
            else if (rand < 0.93) type = ITEM_TYPES.MULTIPLIER;
            else if (rand < 0.97) type = ITEM_TYPES.SHRINK;
            else type = ITEM_TYPES.MEGA_FOOD;
            
            foods.push({ x: newFood.x, y: newFood.y, type: type });
        }
    }
}

// 장애물 생성
function generateObstacles() {
    obstacles = [];
    const obstacleCount = Math.min(level * 10, 100);
    
    for (let i = 0; i < obstacleCount; i++) {
        let obstacle;
        let attempts = 0;
        do {
            obstacle = randomPosition();
            attempts++;
        } while (
            (Array.from(players.values()).some(p => 
                p.snake.some(segment => 
                    Math.abs(segment.x - obstacle.x) < GRID_SIZE * 5 && 
                    Math.abs(segment.y - obstacle.y) < GRID_SIZE * 5)) ||
             obstacles.some(obs => 
                 Math.abs(obs.x - obstacle.x) < GRID_SIZE * 2 && 
                 Math.abs(obs.y - obstacle.y) < GRID_SIZE * 2)) &&
            attempts < 100
        );
        
        if (attempts < 100) {
            obstacles.push(obstacle);
        }
    }
}

// 움직이는 장애물 클래스
class MovingObstacle {
    constructor(x, y) {
        this.x = x;
        this.y = y;
        this.vx = (Math.random() - 0.5) * 2;
        this.vy = (Math.random() - 0.5) * 2;
        this.size = GRID_SIZE;
    }

    update() {
        this.x += this.vx;
        this.y += this.vy;
        
        if (this.x < 0 || this.x >= WORLD_SIZE - this.size) {
            this.vx = -this.vx;
            this.x = Math.max(0, Math.min(WORLD_SIZE - this.size, this.x));
        }
        if (this.y < 0 || this.y >= WORLD_SIZE - this.size) {
            this.vy = -this.vy;
            this.y = Math.max(0, Math.min(WORLD_SIZE - this.size, this.y));
        }
    }
}

// 움직이는 장애물 생성
function generateMovingObstacles() {
    movingObstacles = [];
    const count = Math.min(Math.floor(level / 2), 5);
    
    for (let i = 0; i < count; i++) {
        let pos;
        let attempts = 0;
        do {
            pos = randomPosition();
            attempts++;
        } while (
            (Array.from(players.values()).some(p => 
                p.snake.some(segment => 
                    Math.abs(segment.x - pos.x) < GRID_SIZE * 10 && 
                    Math.abs(segment.y - pos.y) < GRID_SIZE * 10)) &&
            attempts < 100
        );
        
        if (attempts < 100) {
            movingObstacles.push(new MovingObstacle(pos.x, pos.y));
        }
    }
}

// 플레이어 리스폰
function respawnPlayer(player) {
    const safePosition = findSafeRespawnPosition();
    
    player.snake = [{ x: safePosition.x, y: safePosition.y }];
    player.direction = { x: 0, y: 0 };
    player.score = 0;
    player.foodEaten = 0;
    player.alive = true;
    player.respawnTimer = 0;
    player.powerups = {
        invincible: { active: false, timer: 0 },
        speed: { active: false, timer: 0 },
        multiplier: { active: false, timer: 0 }
    };
}

// 플레이어 업데이트
function updatePlayer(player) {
    if (!player.alive && player.respawnTimer > 0) {
        player.respawnTimer--;
        if (player.respawnTimer <= 0) {
            respawnPlayer(player);
        }
        return;
    }
    
    if (!player.alive) return;
    
    // 파워업 업데이트
    Object.keys(player.powerups).forEach(key => {
        if (player.powerups[key].active) {
            player.powerups[key].timer--;
            if (player.powerups[key].timer <= 0) {
                player.powerups[key].active = false;
            }
        }
    });
    
    const head = { 
        x: player.snake[0].x + player.direction.x, 
        y: player.snake[0].y + player.direction.y 
    };
    
    // 벽 충돌
    if (!player.powerups.invincible.active) {
        if (head.x < 0 || head.x >= WORLD_SIZE || head.y < 0 || head.y >= WORLD_SIZE) {
            player.alive = false;
            player.respawnTimer = RESPAWN_TIME;
            return;
        }
        
        // 장애물 충돌
        if (obstacles.some(obs => obs.x === head.x && obs.y === head.y)) {
            player.alive = false;
            player.respawnTimer = RESPAWN_TIME;
            return;
        }
        
        // 움직이는 장애물 충돌
        if (movingObstacles.some(mo => 
            head.x >= mo.x && head.x < mo.x + mo.size &&
            head.y >= mo.y && head.y < mo.y + mo.size)) {
            player.alive = false;
            player.respawnTimer = RESPAWN_TIME;
            return;
        }
    } else {
        // 무적 모드일 때 벽 통과
        if (head.x < 0) head.x = WORLD_SIZE - GRID_SIZE;
        if (head.x >= WORLD_SIZE) head.x = 0;
        if (head.y < 0) head.y = WORLD_SIZE - GRID_SIZE;
        if (head.y >= WORLD_SIZE) head.y = 0;
    }
    
    // 상대방의 몸에 충돌 체크
    Array.from(players.values()).forEach(otherPlayer => {
        if (otherPlayer.id !== player.id && otherPlayer.alive && !player.powerups.invincible.active) {
            if (otherPlayer.snake.some(segment => segment.x === head.x && segment.y === head.y)) {
                player.alive = false;
                player.respawnTimer = RESPAWN_TIME;
                return;
            }
        }
    });
    
    player.snake.unshift(head);
    
    // 음식 먹기
    let foodEatenThisFrame = false;
    foods = foods.filter(food => {
        if (head.x === food.x && head.y === food.y) {
            foodEatenThisFrame = true;
            let points = 0;
            const multiplier = player.powerups.multiplier.active ? 2 : 1;
            
            switch(food.type) {
                case ITEM_TYPES.NORMAL_FOOD:
                    points = 10;
                    player.snake.push({ ...player.snake[player.snake.length - 1] });
                    break;
                case ITEM_TYPES.GOLD_FOOD:
                    points = 50;
                    player.snake.push({ ...player.snake[player.snake.length - 1] });
                    player.snake.push({ ...player.snake[player.snake.length - 1] });
                    break;
                case ITEM_TYPES.MEGA_FOOD:
                    points = 200;
                    for (let i = 0; i < 5; i++) {
                        player.snake.push({ ...player.snake[player.snake.length - 1] });
                    }
                    break;
                case ITEM_TYPES.POISON:
                    if (!player.powerups.invincible.active) {
                        if (player.snake.length > 1) {
                            player.snake.pop();
                            player.snake.pop();
                        }
                    } else {
                        points = 20;
                    }
                    break;
                case ITEM_TYPES.SPEED_BOOST:
                    player.powerups.speed.active = true;
                    player.powerups.speed.timer = 300;
                    break;
                case ITEM_TYPES.INVINCIBLE:
                    player.powerups.invincible.active = true;
                    player.powerups.invincible.timer = 200;
                    break;
                case ITEM_TYPES.MULTIPLIER:
                    player.powerups.multiplier.active = true;
                    player.powerups.multiplier.timer = 250;
                    break;
                case ITEM_TYPES.SHRINK:
                    if (player.snake.length > 3) {
                        player.snake.pop();
                        player.snake.pop();
                    }
                    break;
            }
            
            player.score += points * multiplier;
            player.foodEaten++;
            
            return false;
        }
        return true;
    });
    
    if (!foodEatenThisFrame) {
        player.snake.pop();
    }
}

// 게임 루프
function updateGame() {
    // 움직이는 장애물 업데이트
    movingObstacles.forEach(mo => mo.update());
    
    // 플레이어 업데이트
    players.forEach(player => {
        updatePlayer(player);
    });
    
    // 레벨 업 체크
    const totalScore = Array.from(players.values()).reduce((sum, p) => sum + p.score, 0);
    const newLevel = Math.floor(totalScore / 200) + 1;
    if (newLevel > level) {
        level = newLevel;
        gameSpeed = Math.max(50, 120 - level * 4);
        generateObstacles();
        generateMovingObstacles();
    }
    
    // 음식 생성
    if (foods.length < 5 + Math.floor(level / 2)) {
        generateFood();
    }
    
    // 모든 플레이어에게 게임 상태 전송
    const gameState = {
        players: Array.from(players.values()).map(p => ({
            id: p.id,
            name: p.name,
            snake: p.snake,
            score: p.score,
            foodEaten: p.foodEaten,
            alive: p.alive,
            respawnTimer: p.respawnTimer,
            color: p.color,
            bodyColor: p.bodyColor,
            powerups: p.powerups
        })),
        foods: foods,
        obstacles: obstacles,
        movingObstacles: movingObstacles,
        level: level
    };
    
    io.emit('gameState', gameState);
}

// 초기화
function initGame() {
    level = 1;
    gameSpeed = 120;
    generateObstacles();
    generateMovingObstacles();
    generateFood();
    
    if (gameInterval) {
        clearInterval(gameInterval);
    }
    gameInterval = setInterval(updateGame, gameSpeed);
}

// Socket 연결
io.on('connection', (socket) => {
    console.log('플레이어 연결:', socket.id);
    
    // 새 플레이어 생성
    const colorIndex = players.size % COLORS.length;
    const safePosition = findSafeRespawnPosition();
    
    const player = {
        id: socket.id,
        name: `플레이어 ${players.size + 1}`,
        snake: [{ x: safePosition.x, y: safePosition.y }],
        direction: { x: 0, y: 0 },
        score: 0,
        foodEaten: 0,
        alive: true,
        respawnTimer: 0,
        color: COLORS[colorIndex].color,
        bodyColor: COLORS[colorIndex].bodyColor,
        powerups: {
            invincible: { active: false, timer: 0 },
            speed: { active: false, timer: 0 },
            multiplier: { active: false, timer: 0 }
        }
    };
    
    players.set(socket.id, player);
    
    // 게임이 시작되지 않았으면 시작
    if (players.size === 1) {
        initGame();
    }
    
    // 현재 게임 상태 전송
    socket.emit('connected', {
        playerId: socket.id,
        playerName: player.name,
        color: player.color
    });
    
    // 방향 변경
    socket.on('direction', (direction) => {
        const player = players.get(socket.id);
        if (player && player.alive) {
            // 반대 방향으로는 갈 수 없음
            if (direction.x !== -player.direction.x || direction.y !== -player.direction.y) {
                player.direction = direction;
            }
        }
    });
    
    // 이름 변경
    socket.on('setName', (name) => {
        const player = players.get(socket.id);
        if (player) {
            player.name = name || `플레이어 ${players.size}`;
        }
    });
    
    // 연결 해제
    socket.on('disconnect', () => {
        console.log('플레이어 연결 해제:', socket.id);
        players.delete(socket.id);
        
        if (players.size === 0) {
            clearInterval(gameInterval);
            gameInterval = null;
            foods = [];
            obstacles = [];
            movingObstacles = [];
            level = 1;
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`서버가 포트 ${PORT}에서 실행 중입니다.`);
    console.log(`http://localhost:${PORT} 에서 접속하세요.`);
});

