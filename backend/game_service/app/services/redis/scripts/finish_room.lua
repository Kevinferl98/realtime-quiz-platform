-- Ends the game with a final status and drops the engine lease.
-- Fenced: only the current lease owner may end the game.
-- KEYS[1] = room:{room_id}
-- KEYS[2] = room:{room_id}:engine
-- KEYS[3] = rooms:active
-- ARGV[1] = owner token
-- ARGV[2] = final status (FINISHED | CANCELLED | ERROR)
-- ARGV[3] = room_id
--
-- Returns 1 = finished, -1 = lease lost.

if redis.call("GET", KEYS[2]) ~= ARGV[1] then
    return -1
end

if redis.call("EXISTS", KEYS[1]) == 1 then
    redis.call("HSET", KEYS[1], "status", ARGV[2], "phase", "DONE", "question_state", "CLOSED")
end

redis.call("SREM", KEYS[3], ARGV[3])
redis.call("DEL", KEYS[2])
return 1
