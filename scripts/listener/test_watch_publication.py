import unittest
from unittest.mock import Mock, patch
from watch_publication import actions, dispatch, DEPLOY, PUBLISH, Wakeups


class ListenerTest(unittest.TestCase):
    def test_burst_and_cooldown(self):
        w = Wakeups()
        w.observe({'a': PUBLISH}, 0)
        w.observe({'a': PUBLISH, 'b': PUBLISH}, 4)
        self.assertEqual(list(w.due(7)), [])
        self.assertEqual(list(w.due(8)), [PUBLISH])
        w.observe({'a': DEPLOY, 'b': PUBLISH, 'c': PUBLISH}, 12)
        self.assertEqual(list(w.due(20)), [DEPLOY])
        self.assertEqual(list(w.due(68)), [PUBLISH])
        w.observe({'a': DEPLOY, 'b': PUBLISH, 'c': PUBLISH}, 90)
        self.assertEqual(list(w.due(100)), [])

    def test_reconciled_before_dispatch(self):
        w = Wakeups()
        w.observe({'a': PUBLISH}, 0)
        w.observe({}, 6)
        self.assertEqual(list(w.due(8)), [])

    @patch('watch_publication.subprocess.run')
    def test_fixed_workflows_only(self, run):
        def doc(key, **data):
            return Mock(id=key, to_dict=lambda: data)
        batch = [doc('a',state='committed',target='portfolio'), doc('b',state='queued',payload='private'),
                 doc('c',state='committed',target='perspectives'),doc('d',state='failed')]
        self.assertEqual(actions(batch), {'b':PUBLISH,'c':DEPLOY})
        dispatch(DEPLOY)
        self.assertEqual(run.call_args.args[0], ['gh','workflow','run','publish.yml','--ref','main',
                                                 '--repo','github.com/'+DEPLOY])
        with self.assertRaises(ValueError):
            dispatch('other')
        run.assert_called_once()
