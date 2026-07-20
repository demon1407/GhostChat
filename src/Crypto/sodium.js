import _sodium from 'libsodium-wrappers-sumo';

let sodium;

export const getSodium = async () => {
  if (!sodium) {
    await _sodium.ready;
    sodium = _sodium;
  }
  return sodium;
};
