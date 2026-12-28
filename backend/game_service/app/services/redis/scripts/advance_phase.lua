-- Moves the game to a new phase and stores its deadline (Redis server time).
-- Fenced: only the current lease owner may advance the game.
-- KEYS[1] = room:{room_id}
-- KEYS[2] = room:{room_id}:engine
-- KEYS[3] = room:{room_id}:answers:{previous_question_index}
-- ARGV[1] = owner token
-- ARGV[2] = phase (QUESTION_OPEN | REVEAL | LEADERBOARD)
-- ARGV[3] = question index
-- ARGV[4] = phase duration in seconds
--
-- Returns the deadline as a string, -1 if the lease is lost,
-- or -2 if the room no longer exists.

if redis.call("GET", KEYS[2]) ~= ARGV[1] then
    return -1
end

if redis.call("EXISTS", KEYS[1]) == 0 then
    return -2
end

local t = redis.call("TIME")
local now = tonumber(t[1]) + tonumber(t[2]) / 1000000
local deadline = now + tonumber(ARGV[4])

redis.call("HSET", KEYS[1],
    "phase", ARGV[2],
    "current_question_index", ARGV[3],
    "phase_deadline", string.format("%.6f", deadline)
)

if ARGV[2] == "QUESTION_OPEN" then
    -- Answers of the previous question are kept until now so that reconnecting
    -- players can still see what they picked during the reveal.
    redis.call("DEL", KEYS[3])
    redis.call("HSET", KEYS[1],
        "question_start_timestamp", string.format("%.6f", now),
        "question_state", "OPEN"
    )
end

return string.format("%.6f", deadline)
