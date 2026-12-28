-- Takes over the engine of a started room whose lease has expired.
-- KEYS[1] = room:{room_id}
-- KEYS[2] = room:{room_id}:engine
-- KEYS[3] = rooms:active
-- ARGV[1] = owner token
-- ARGV[2] = lease duration in milliseconds
-- ARGV[3] = room_id
-- ARGV[4] = max engine failures before the game is aborted
-- ARGV[5] = seconds past the phase deadline after which the game is considered stale
--
-- Returns 1 = claimed, 0 = nothing to do,
-- -2 = aborted (too many engine failures), -3 = aborted (stale game),
-- -4 = aborted (the room expired; returned to a single caller, who notifies the players).

local room_key = KEYS[1]
local engine_key = KEYS[2]
local active_key = KEYS[3]

if redis.call("EXISTS", room_key) == 0 then
    if redis.call("SREM", active_key, ARGV[3]) == 1 then
        return -4
    end
    return 0
end

if redis.call("HGET", room_key, "status") ~= "STARTED" then
    redis.call("SREM", active_key, ARGV[3])
    return 0
end

if redis.call("EXISTS", engine_key) == 1 then
    return 0
end

local function abort()
    redis.call("HSET", room_key, "status", "ERROR", "phase", "DONE", "question_state", "CLOSED")
    redis.call("SREM", active_key, ARGV[3])
end

local failures = tonumber(redis.call("HGET", room_key, "engine_failures") or "0")
if failures >= tonumber(ARGV[4]) then
    abort()
    return -2
end

local deadline = tonumber(redis.call("HGET", room_key, "phase_deadline") or "")
if deadline then
    local t = redis.call("TIME")
    local now = tonumber(t[1]) + tonumber(t[2]) / 1000000
    if now - deadline > tonumber(ARGV[5]) then
        abort()
        return -3
    end
end

redis.call("SET", engine_key, ARGV[1], "PX", ARGV[2])
return 1
