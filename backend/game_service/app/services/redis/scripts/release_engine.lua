-- Gives up the engine lease so that another replica can take over immediately.
-- KEYS[1] = room:{room_id}:engine
-- KEYS[2] = room:{room_id}
-- ARGV[1] = owner token
-- ARGV[2] = "1" if the engine stopped because of an error, "0" otherwise

if redis.call("GET", KEYS[1]) ~= ARGV[1] then
    return 0
end

redis.call("DEL", KEYS[1])

-- HINCRBY on an expired room would recreate it as a partial hash without a TTL.
if ARGV[2] == "1" and redis.call("EXISTS", KEYS[2]) == 1 then
    redis.call("HINCRBY", KEYS[2], "engine_failures", 1)
end

return 1
