-- Starts the game and hands its engine lease to the calling replica.
-- KEYS[1] = room:{room_id}
-- KEYS[2] = room:{room_id}:engine
-- KEYS[3] = rooms:active
-- ARGV[1] = owner token
-- ARGV[2] = lease duration in milliseconds
-- ARGV[3] = room_id
--
-- Returns 1 = started, 0 = already started or over, -1 = the room no longer exists.

if redis.call("EXISTS", KEYS[1]) == 0 then
    return -1
end

if redis.call("HGET", KEYS[1], "status") ~= "CREATED" then
    return 0
end

redis.call("HSET", KEYS[1], "status", "STARTED", "engine_failures", 0)
redis.call("SET", KEYS[2], ARGV[1], "PX", ARGV[2])
redis.call("SADD", KEYS[3], ARGV[3])
return 1
