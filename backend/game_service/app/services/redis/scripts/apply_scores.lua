-- Closes a question, awards its points and starts the reveal phase.
-- Fenced and idempotent: points of a question are awarded at most once,
-- even if a new engine owner replays the question after a crash.
-- KEYS[1] = room:{room_id}
-- KEYS[2] = room:{room_id}:engine
-- KEYS[3] = room:{room_id}:scores
-- ARGV[1] = owner token
-- ARGV[2] = question index
-- ARGV[3] = reveal duration in seconds
-- ARGV[4..] = player_id, points, player_id, points, ...
--
-- Returns the reveal deadline as a string, -1 if the lease is lost,
-- or -2 if the room no longer exists.

if redis.call("GET", KEYS[2]) ~= ARGV[1] then
    return -1
end

if redis.call("EXISTS", KEYS[1]) == 0 then
    return -2
end

local index = tonumber(ARGV[2])
local last_scored = tonumber(redis.call("HGET", KEYS[1], "last_scored_index") or "-1")

if last_scored < index then
    for i = 4, #ARGV, 2 do
        redis.call("ZINCRBY", KEYS[3], ARGV[i + 1], ARGV[i])
    end
    redis.call("HSET", KEYS[1], "last_scored_index", index)
end

local t = redis.call("TIME")
local now = tonumber(t[1]) + tonumber(t[2]) / 1000000
local deadline = now + tonumber(ARGV[3])

redis.call("HSET", KEYS[1],
    "phase", "REVEAL",
    "question_state", "CLOSED",
    "phase_deadline", string.format("%.6f", deadline)
)

return string.format("%.6f", deadline)
