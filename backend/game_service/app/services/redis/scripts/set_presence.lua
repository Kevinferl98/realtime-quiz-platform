-- Marks a player as connected through the given connection (the newest one wins).
-- KEYS[1] = room:{room_id}:online
-- KEYS[2] = room:{room_id}
-- ARGV[1] = player_id
-- ARGV[2] = connection_id
--
-- Returns the connection it replaced, or false if there was none.

local previous = redis.call("HGET", KEYS[1], ARGV[1])
redis.call("HSET", KEYS[1], ARGV[1], ARGV[2])

local ttl = redis.call("TTL", KEYS[2])
if ttl > 0 then
    redis.call("EXPIRE", KEYS[1], ttl)
end

return previous
