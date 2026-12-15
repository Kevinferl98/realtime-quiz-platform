-- Marks a player as disconnected, unless a newer connection already replaced this one.
-- KEYS[1] = room:{room_id}:online
-- ARGV[1] = player_id
-- ARGV[2] = connection_id
--
-- Returns 1 if the connection was the player's current one, 0 otherwise.

if redis.call("HGET", KEYS[1], ARGV[1]) ~= ARGV[2] then
    return 0
end

redis.call("HDEL", KEYS[1], ARGV[1])
return 1
