-- Stores a guest's resume token, which expires together with the room.
-- KEYS[1] = room:{room_id}:resume
-- KEYS[2] = room:{room_id}
-- ARGV[1] = hashed token
-- ARGV[2] = player_id
--
-- Returns 1 = saved, -1 = the room no longer exists.

if redis.call("EXISTS", KEYS[2]) == 0 then
    return -1
end

redis.call("HSET", KEYS[1], ARGV[1], ARGV[2])

local ttl = redis.call("TTL", KEYS[2])
if ttl > 0 then
    redis.call("EXPIRE", KEYS[1], ttl)
end

return 1
